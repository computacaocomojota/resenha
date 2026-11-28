import { PixBrCodeBuilder } from '../pix/PixBrCodeBuilder';
import { PixReceiver } from '../pix/PixReceiver';
import { Receipt } from '../receipt/Receipt';
import { Money } from '../shared/Money';
import { Participant } from './Participant';

export interface ParticipantShareSummary {
  participantId: string;
  participantName: string;
  consumedTotal: Money;
  alreadyPaidReceiptsTotal: Money;
  netOwed: Money;
  itemLines: Array<{
    receiptId: string;
    receiptTitle: string;
    itemDescription: string;
    share: Money;
  }>;
}

export interface PixTransferInstruction {
  id: string;
  fromParticipantId: string;
  fromParticipantName: string;
  toReceiverId: string;
  toReceiverName: string;
  pixKeyFormatted: string;
  pixKeyTypeLabel: string;
  amount: Money;
  brCodePayload: string;
}

export interface DirectReceiptPayment {
  id: string;
  fromParticipantId: string;
  toParticipantId?: string;
  toReceiverId?: string;
  toName: string;
  pixKeyFormatted?: string;
  pixKeyTypeLabel?: string;
  amount: Money;
  brCodePayload?: string;
  receiptTitles: string[];
  itemLines: Array<{
    receiptTitle: string;
    itemDescription: string;
    share: Money;
  }>;
}

export interface SettlementReport {
  totalConsumedAssigned: Money;
  totalUnassigned: Money;
  grandTotalAllReceipts: Money;
  participantSummaries: ParticipantShareSummary[];
  receiverTargets: Map<string, Money>;
  transfers: PixTransferInstruction[];
  directPaymentsByParticipant: Map<string, DirectReceiptPayment[]>;
}

/**
 * Domain Service implementing Strategy-based settlement calculation across 1 or multiple Pix receivers.
 */
export class SettlementCalculator {
  static calculate(params: {
    participants: readonly Participant[];
    receipts: readonly Receipt[];
    pixReceivers: readonly PixReceiver[];
    sessionTitle: string;
  }): SettlementReport {
    const { participants, receipts, pixReceivers, sessionTitle } = params;

    const itemLinesMap = new Map<string, ParticipantShareSummary['itemLines']>();
    const consumedMap = new Map<string, Money>();
    const paidByParticipantMap = new Map<string, Money>();

    for (const p of participants) {
      itemLinesMap.set(p.id, []);
      consumedMap.set(p.id, Money.zero());
      paidByParticipantMap.set(p.id, Money.zero());
    }

    let totalConsumedAssigned = Money.zero();
    let totalUnassigned = Money.zero();
    let grandTotalAllReceipts = Money.zero();

    for (const receipt of receipts) {
      const receiptGrand = receipt.grandTotal();
      grandTotalAllReceipts = grandTotalAllReceipts.add(receiptGrand);
      totalUnassigned = totalUnassigned.add(receipt.unassignedSubtotal());

      if (receipt.paidByParticipantId && paidByParticipantMap.has(receipt.paidByParticipantId)) {
        paidByParticipantMap.set(
          receipt.paidByParticipantId,
          (paidByParticipantMap.get(receipt.paidByParticipantId) ?? Money.zero()).add(receiptGrand),
        );
      }

      const sharesByReceipt = receipt.computeParticipantTotals();
      for (const [pid, amount] of sharesByReceipt.entries()) {
        totalConsumedAssigned = totalConsumedAssigned.add(amount);
        consumedMap.set(pid, (consumedMap.get(pid) ?? Money.zero()).add(amount));
      }

      // Build detailed line breakdown per item (including proportional fees/discounts if applicable)
      for (const item of receipt.items) {
        const shares = item.computeShares();
        for (const [pid, share] of shares.entries()) {
          const list = itemLinesMap.get(pid);
          if (list) {
            list.push({
              receiptId: receipt.id,
              receiptTitle: receipt.storeName,
              itemDescription: item.description,
              share,
            });
          }
        }
      }
    }

    const participantSummaries: ParticipantShareSummary[] = participants.map((p) => {
      const consumed = consumedMap.get(p.id) ?? Money.zero();
      const paid = paidByParticipantMap.get(p.id) ?? Money.zero();
      const net = consumed.subtract(paid);
      return {
        participantId: p.id,
        participantName: p.name,
        consumedTotal: consumed,
        alreadyPaidReceiptsTotal: paid,
        netOwed: net,
        itemLines: itemLinesMap.get(p.id) ?? [],
      };
    });

    const receiverTargets = SettlementCalculator.computeReceiverTargets(
      pixReceivers,
      receipts,
      totalConsumedAssigned,
    );

    const transfers = SettlementCalculator.buildTransfers(
      participantSummaries,
      pixReceivers,
      receiverTargets,
      sessionTitle,
    );

    const directPaymentsByParticipant = SettlementCalculator.buildDirectReceiptPayments(
      participants,
      receipts,
      pixReceivers,
      receiverTargets,
    );

    return {
      totalConsumedAssigned,
      totalUnassigned,
      grandTotalAllReceipts,
      participantSummaries,
      receiverTargets,
      transfers,
      directPaymentsByParticipant,
    };
  }

  /**
   * Computes who each participant needs to pay based strictly on which receipt(s)
   * their consumed items belong to (`receipt.paidByParticipantId`).
   * Receipts without an explicit buyer fall back to the configured Pix receivers.
   */
  private static buildDirectReceiptPayments(
    participants: readonly Participant[],
    receipts: readonly Receipt[],
    pixReceivers: readonly PixReceiver[],
    receiverTargets: Map<string, Money>,
  ): Map<string, DirectReceiptPayment[]> {
    const result = new Map<string, DirectReceiptPayment[]>();
    const participantMap = new Map(participants.map((p) => [p.id, p]));
    const receiverByParticipant = new Map<string, PixReceiver>();
    for (const rx of pixReceivers) {
      if (rx.linkedParticipantId && !receiverByParticipant.has(rx.linkedParticipantId)) {
        receiverByParticipant.set(rx.linkedParticipantId, rx);
      }
    }

    for (const participant of participants) {
      const byBuyer = new Map<
        string,
        {
          amountCents: number;
          receiptTitles: Set<string>;
          itemLines: DirectReceiptPayment['itemLines'];
        }
      >();
      let unlinkedCents = 0;
      const unlinkedReceipts = new Set<string>();
      const unlinkedLines: DirectReceiptPayment['itemLines'] = [];

      for (const receipt of receipts) {
        const totals = receipt.computeParticipantTotals();
        const owedOnReceipt = totals.get(participant.id);
        if (!owedOnReceipt || !owedOnReceipt.isPositive()) continue;

        const itemsOnReceipt: DirectReceiptPayment['itemLines'] = [];
        for (const item of receipt.items) {
          const share = item.computeShares().get(participant.id);
          if (share && share.isPositive()) {
            itemsOnReceipt.push({
              receiptTitle: receipt.storeName,
              itemDescription: item.description,
              share,
            });
          }
        }

        const buyerId = receipt.paidByParticipantId;
        if (buyerId) {
          if (buyerId === participant.id) {
            // Consumed from a receipt they paid themselves — no self-Pix needed
            continue;
          }
          const bucket = byBuyer.get(buyerId) ?? {
            amountCents: 0,
            receiptTitles: new Set<string>(),
            itemLines: [],
          };
          bucket.amountCents += owedOnReceipt.cents;
          bucket.receiptTitles.add(receipt.storeName);
          bucket.itemLines.push(...itemsOnReceipt);
          byBuyer.set(buyerId, bucket);
        } else {
          unlinkedCents += owedOnReceipt.cents;
          unlinkedReceipts.add(receipt.storeName);
          unlinkedLines.push(...itemsOnReceipt);
        }
      }

      const payments: DirectReceiptPayment[] = [];

      for (const [buyerId, bucket] of byBuyer.entries()) {
        const buyerName = participantMap.get(buyerId)?.name ?? 'Comprador';
        const rx = receiverByParticipant.get(buyerId);
        const amount = Money.fromCents(bucket.amountCents);
        const brCodePayload = rx
          ? new PixBrCodeBuilder()
              .withPixKey(rx.pixKey)
              .withReceiverName(rx.name)
              .withCity(rx.city)
              .withAmount(amount)
              .withTxId(`RES${payments.length + 1}`)
              .build()
          : undefined;

        payments.push({
          id: `${participant.id}->buyer:${buyerId}`,
          fromParticipantId: participant.id,
          toParticipantId: buyerId,
          toReceiverId: rx?.id,
          toName: rx?.name ?? buyerName,
          pixKeyFormatted: rx?.pixKey.raw,
          pixKeyTypeLabel: rx?.pixKey.typeLabel,
          amount,
          brCodePayload,
          receiptTitles: Array.from(bucket.receiptTitles),
          itemLines: bucket.itemLines,
        });
      }

      if (unlinkedCents > 0 && pixReceivers.length > 0) {
        const eligible = pixReceivers.filter(
          (r) => r.linkedParticipantId !== participant.id,
        );
        const targets = eligible.length > 0 ? eligible : pixReceivers;
        const weights = targets.map((r) => Math.max(1, receiverTargets.get(r.id)?.cents ?? 1));
        const split = Money.fromCents(unlinkedCents).allocateProportional(weights);

        targets.forEach((rx, idx) => {
          const shareAmount = split[idx];
          if (!shareAmount.isPositive() || rx.linkedParticipantId === participant.id) return;
          const brCodePayload = new PixBrCodeBuilder()
            .withPixKey(rx.pixKey)
            .withReceiverName(rx.name)
            .withCity(rx.city)
            .withAmount(shareAmount)
            .withTxId(`RESU${idx + 1}`)
            .build();
          payments.push({
            id: `${participant.id}->rx:${rx.id}`,
            fromParticipantId: participant.id,
            toParticipantId: rx.linkedParticipantId,
            toReceiverId: rx.id,
            toName: rx.name,
            pixKeyFormatted: rx.pixKey.raw,
            pixKeyTypeLabel: rx.pixKey.typeLabel,
            amount: shareAmount,
            brCodePayload,
            receiptTitles: Array.from(unlinkedReceipts),
            itemLines: unlinkedLines,
          });
        });
      }

      result.set(participant.id, payments);
    }

    return result;
  }

  private static computeReceiverTargets(
    pixReceivers: readonly PixReceiver[],
    receipts: readonly Receipt[],
    totalAssigned: Money,
  ): Map<string, Money> {
    const targets = new Map<string, Money>();
    if (pixReceivers.length === 0 || totalAssigned.isZero()) {
      return targets;
    }

    if (pixReceivers.length === 1) {
      targets.set(pixReceivers[0].id, totalAssigned);
      return targets;
    }

    // Check if receivers have explicit rules (fixed / percentage / paid receipts / equal)
    const hasPaidReceiptsLinked = pixReceivers.some(
      (r) =>
        r.rule === 'by_paid_receipts' &&
        r.linkedParticipantId &&
        receipts.some((rec) => rec.paidByParticipantId === r.linkedParticipantId),
    );

    if (hasPaidReceiptsLinked) {
      const weights = pixReceivers.map((r) => {
        if (r.rule === 'fixed_amount') return r.fixedAmount.cents;
        if (r.rule === 'by_paid_receipts' && r.linkedParticipantId) {
          const paid = receipts
            .filter((rec) => rec.paidByParticipantId === r.linkedParticipantId)
            .reduce((acc, rec) => acc.add(rec.grandTotal()), Money.zero());
          return paid.cents;
        }
        return r.percentage;
      });
      const allocated = totalAssigned.allocateProportional(weights);
      pixReceivers.forEach((r, idx) => targets.set(r.id, allocated[idx]));
      return targets;
    }

    const fixedReceivers = pixReceivers.filter((r) => r.rule === 'fixed_amount');
    if (fixedReceivers.length > 0 && fixedReceivers.length < pixReceivers.length) {
      let remaining = totalAssigned;
      for (const r of fixedReceivers) {
        const capped = r.fixedAmount.cents > remaining.cents ? remaining : r.fixedAmount;
        targets.set(r.id, capped);
        remaining = remaining.subtract(capped);
      }
      const others = pixReceivers.filter((r) => r.rule !== 'fixed_amount');
      const weights = others.map((r) => (r.rule === 'percentage' ? r.percentage : 1));
      const splitRemaining = remaining.allocateProportional(weights);
      others.forEach((r, idx) => targets.set(r.id, splitRemaining[idx]));
      return targets;
    }

    const percentageMode = pixReceivers.some((r) => r.rule === 'percentage');
    const weights = pixReceivers.map((r) => (percentageMode ? r.percentage : 1));
    const allocated = totalAssigned.allocateProportional(weights);
    pixReceivers.forEach((r, idx) => targets.set(r.id, allocated[idx]));
    return targets;
  }

  private static buildTransfers(
    summaries: ParticipantShareSummary[],
    pixReceivers: readonly PixReceiver[],
    receiverTargets: Map<string, Money>,
    sessionTitle: string,
  ): PixTransferInstruction[] {
    if (pixReceivers.length === 0) return [];

    // Check if receivers are linked to participants who paid receipts (net-balance mode)
    const anyReceiverPaidReceipt = pixReceivers.some(
      (r) =>
        r.linkedParticipantId &&
        summaries.some(
          (s) => s.participantId === r.linkedParticipantId && s.alreadyPaidReceiptsTotal.isPositive(),
        ),
    );

    const debtors = summaries
      .map((s) => {
        // If receiver is the same participant and no paid-receipts net calculation is active,
        // they still might be excluded from transferring to themselves when single receiver.
        const oweAmount = anyReceiverPaidReceipt ? s.netOwed : s.consumedTotal;
        return {
          participantId: s.participantId,
          participantName: s.participantName,
          remainingCents: oweAmount.isPositive() ? oweAmount.cents : 0,
        };
      })
      .filter((d) => d.remainingCents > 0);

    // If single receiver linked to a participant and no paid-receipt tracking was used,
    // skip transferring from that participant to themselves.
    if (!anyReceiverPaidReceipt && pixReceivers.length === 1 && pixReceivers[0].linkedParticipantId) {
      const selfId = pixReceivers[0].linkedParticipantId;
      const filteredDebtors = debtors.filter((d) => d.participantId !== selfId);
      return filteredDebtors.map((d, idx) =>
        SettlementCalculator.createInstruction(
          d.participantId,
          d.participantName,
          pixReceivers[0],
          Money.fromCents(d.remainingCents),
          `${sessionTitle}${idx}`,
        ),
      );
    }

    // Greedy settlement matching debtors -> receivers
    const receiverPool = pixReceivers.map((r) => ({
      receiver: r,
      remainingCents: anyReceiverPaidReceipt
        ? Math.max(
            0,
            (summaries.find((s) => s.participantId === r.linkedParticipantId)
              ?.alreadyPaidReceiptsTotal.cents ?? 0) -
              (summaries.find((s) => s.participantId === r.linkedParticipantId)
                ?.consumedTotal.cents ?? 0),
          )
        : (receiverTargets.get(r.id)?.cents ?? 0),
    }));

    // Fallback: if all receiverPool amounts are 0 (e.g., paid receipts matched consumed), use targets
    const totalPool = receiverPool.reduce((acc, r) => acc + r.remainingCents, 0);
    if (totalPool === 0) {
      receiverPool.forEach((entry) => {
        entry.remainingCents = receiverTargets.get(entry.receiver.id)?.cents ?? 0;
      });
    }

    const instructions: PixTransferInstruction[] = [];
    let dIdx = 0;
    let rIdx = 0;

    while (dIdx < debtors.length && rIdx < receiverPool.length) {
      const debtor = debtors[dIdx];
      const target = receiverPool[rIdx];

      if (debtor.remainingCents <= 0) {
        dIdx += 1;
        continue;
      }
      if (target.remainingCents <= 0) {
        rIdx += 1;
        continue;
      }

      // Avoid self-transfer if possible when multiple receivers exist
      if (
        target.receiver.linkedParticipantId === debtor.participantId &&
        rIdx + 1 < receiverPool.length
      ) {
        const nextTarget = receiverPool[rIdx + 1];
        if (nextTarget.remainingCents > 0) {
          const transferCents = Math.min(debtor.remainingCents, nextTarget.remainingCents);
          debtor.remainingCents -= transferCents;
          nextTarget.remainingCents -= transferCents;
          instructions.push(
            SettlementCalculator.createInstruction(
              debtor.participantId,
              debtor.participantName,
              nextTarget.receiver,
              Money.fromCents(transferCents),
              `RESENHA${instructions.length + 1}`,
            ),
          );
          continue;
        }
      }

      const transferCents = Math.min(debtor.remainingCents, target.remainingCents);
      debtor.remainingCents -= transferCents;
      target.remainingCents -= transferCents;

      if (target.receiver.linkedParticipantId !== debtor.participantId && transferCents > 0) {
        instructions.push(
          SettlementCalculator.createInstruction(
            debtor.participantId,
            debtor.participantName,
            target.receiver,
            Money.fromCents(transferCents),
            `RESENHA${instructions.length + 1}`,
          ),
        );
      }
    }

    return instructions;
  }

  private static createInstruction(
    fromId: string,
    fromName: string,
    receiver: PixReceiver,
    amount: Money,
    txRef: string,
  ): PixTransferInstruction {
    const brCodePayload = new PixBrCodeBuilder()
      .withPixKey(receiver.pixKey)
      .withReceiverName(receiver.name)
      .withCity(receiver.city)
      .withAmount(amount)
      .withTxId(txRef)
      .build();

    return {
      id: `${fromId}->${receiver.id}`,
      fromParticipantId: fromId,
      fromParticipantName: fromName,
      toReceiverId: receiver.id,
      toReceiverName: receiver.name,
      pixKeyFormatted: receiver.pixKey.raw,
      pixKeyTypeLabel: receiver.pixKey.typeLabel,
      amount,
      brCodePayload,
    };
  }
}
