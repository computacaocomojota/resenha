import { describe, expect, it } from 'vitest';
import { computeCrc16Ccitt, PixBrCodeBuilder } from '../pix/PixBrCodeBuilder';
import { PixKey } from '../pix/PixKey';
import { Receipt } from '../receipt/Receipt';
import { ReceiptItem } from '../receipt/ReceiptItem';
import { ResenhaSession } from '../session/ResenhaSession';
import { Money } from '../shared/Money';

describe('Money Value Object', () => {
  it('allocates evenly without losing cents (Hamilton Largest Remainder)', () => {
    const ten = Money.fromReais(10);
    const parts = ten.allocateEvenly(3);
    expect(parts.map((p) => p.cents)).toEqual([334, 333, 333]);
    expect(Money.sum(parts).cents).toBe(1000);
  });

  it('parses Brazilian and dot currency strings', () => {
    expect(Money.parse('R$ 490,92')?.cents).toBe(49092);
    expect(Money.parse('1.234,56')?.cents).toBe(123456);
    expect(Money.parse('73.79')?.cents).toBe(7379);
  });
});

describe('PixKey & PixBrCodeBuilder', () => {
  it('classifies email, phone, and EVP keys properly', () => {
    const email = PixKey.fromUserInput('joao@resenha.com.br');
    expect(email.type).toBe('email');

    const phone = PixKey.fromUserInput('(73) 99988-7766');
    expect(phone.type).toBe('phone');
    expect(phone.normalized).toBe('+5573999887766');

    const evp = PixKey.fromUserInput('123e4567-e89b-12d3-a456-426614174000');
    expect(evp.type).toBe('evp');
  });

  it('builds valid EMV Pix payload with CRC16-CCITT', () => {
    const payload = new PixBrCodeBuilder()
      .withPixKey(PixKey.fromUserInput('joao@resenha.com.br'))
      .withReceiverName('Joao Silva')
      .withCity('Ilheus')
      .withAmount(Money.fromReais(55.4))
      .withTxId('RESENHA1')
      .build();

    expect(payload.startsWith('000201')).toBe(true);
    expect(payload).toContain('br.gov.bcb.pix');
    expect(payload).toContain('540555.40');
    const bodyWithoutCrc = payload.slice(0, -4);
    const crc = payload.slice(-4);
    expect(crc).toBe(computeCrc16Ccitt(bodyWithoutCrc));
  });
});

describe('ResenhaSession & Multi-Pix SettlementCalculator', () => {
  it('splits items, handles extra fee, and settles across multiple Pix receivers', () => {
    const session = new ResenhaSession({ title: 'Churrasco Ilheus' });
    const joao = session.addParticipant('Joao');
    const maria = session.addParticipant('Maria');
    const lucas = session.addParticipant('Lucas');

    const r1 = new Receipt({
      id: 'rec_1',
      title: 'Atakarejo 1',
      paidByParticipantId: joao.id,
      items: [
        new ReceiptItem({
          id: 'i1',
          lineNumber: 1,
          description: 'PICANHA KG',
          totalPrice: Money.fromReais(120),
          claims: { [joao.id]: 1, [maria.id]: 1, [lucas.id]: 1 },
        }),
      ],
    });

    const r2 = new Receipt({
      id: 'rec_2',
      title: 'Atakarejo 2',
      paidByParticipantId: maria.id,
      items: [
        new ReceiptItem({
          id: 'i2',
          lineNumber: 1,
          description: 'HEINEKEN Z ALC',
          totalPrice: Money.fromReais(30),
          claims: { [maria.id]: 1, [lucas.id]: 1 },
        }),
      ],
    });

    session.addReceipt(r1);
    session.addReceipt(r2);

    // Joao consumed 40, paid 120 -> owed +80
    // Maria consumed 40 + 15 = 55, paid 30 -> owes 25
    // Lucas consumed 40 + 15 = 55, paid 0 -> owes 55
    session.addPixReceiver({
      name: 'Joao',
      pixKeyRaw: 'joao@pix.com',
      linkedParticipantId: joao.id,
    });
    session.addPixReceiver({
      name: 'Maria',
      pixKeyRaw: 'maria@pix.com',
      linkedParticipantId: maria.id,
    });

    const report = session.calculateSettlement();
    expect(report.grandTotalAllReceipts.cents).toBe(15000);
    expect(report.totalUnassigned.cents).toBe(0);

    // Both Maria (25) and Lucas (55) should pay Joao (80 total)
    const totalTransfers = Money.sum(report.transfers.map((t) => t.amount));
    expect(totalTransfers.cents).toBe(8000);
    expect(report.transfers.every((t) => t.toReceiverName === 'Joao')).toBe(true);
  });

  it('supports single Pix receiver when nobody paid receipts explicitly', () => {
    const session = new ResenhaSession();
    const a = session.addParticipant('Ana');
    const b = session.addParticipant('Beto');

    session.addReceipt(
      new Receipt({
        id: 'r1',
        title: 'Mercado',
        items: [
          new ReceiptItem({
            id: 'i1',
            lineNumber: 1,
            description: 'Gelo + Carvao',
            totalPrice: Money.fromReais(20),
            claims: { [a.id]: 1, [b.id]: 1 },
          }),
        ],
      }),
    );

    session.addPixReceiver({
      name: 'Ana',
      pixKeyRaw: 'ana@email.com',
      linkedParticipantId: a.id,
    });

    const report = session.calculateSettlement();
    expect(report.transfers).toHaveLength(1);
    expect(report.transfers[0].fromParticipantName).toBe('Beto');
    expect(report.transfers[0].toReceiverName).toBe('Ana');
    expect(report.transfers[0].amount.cents).toBe(1000);
  });

  it('enforces discrete item quantity limits and supports splitting total among consumers', () => {
    const heineken = new ReceiptItem({
      id: 'i_heineken',
      lineNumber: 1,
      description: 'CERVEJA HEINEKEN',
      quantity: 4,
      unit: 'UN',
      totalPrice: Money.fromReais(20),
    });

    expect(heineken.allocationMode).toBe('by_quantity');
    expect(heineken.remainingQuantity()).toBe(4);

    // Joao claims 3, Maria tries to claim 3 -> clamped to remaining 1 (limit = 4!)
    heineken.setParticipantWeight('joao', 3);
    heineken.setParticipantWeight('maria', 3);
    expect(heineken.totalClaimedQuantity()).toBe(4);
    expect(heineken.getClaimWeight('maria')).toBe(1);
    expect(heineken.remainingQuantity()).toBe(0);
    expect(heineken.isFullyAssigned()).toBe(true);

    // Third participant cannot be toggled when limit is reached
    heineken.toggleParticipantClaim('lucas');
    expect(heineken.isClaimedBy('lucas')).toBe(false);

    const qtyShares = heineken.computeShares();
    expect(qtyShares.get('joao')?.cents).toBe(1500);
    expect(qtyShares.get('maria')?.cents).toBe(500);

    // Now test partial quantity (e.g. Joao 1, Maria 1 -> 2/4 UN), then switch to 'by_consumers'
    // to divide the entire R$ 20,00 among only who consumed regardless of quantity
    heineken.setParticipantWeight('joao', 1);
    heineken.setParticipantWeight('maria', 1);
    expect(heineken.remainingQuantity()).toBe(2);
    expect(heineken.unassignedAmount().cents).toBe(1000);
    expect(heineken.isFullyAssigned()).toBe(false);

    heineken.setAllocationMode('by_consumers');
    expect(heineken.isFullyAssigned()).toBe(true);
    expect(heineken.unassignedAmount().cents).toBe(0);
    const consumerShares = heineken.computeShares();
    expect(consumerShares.get('joao')?.cents).toBe(1000);
    expect(consumerShares.get('maria')?.cents).toBe(1000);
  });

  it('computes direct receipt-based Pix obligations only for receipts consumed by each friend', () => {
    const session = new ResenhaSession({ title: 'Churrasco' });
    const joao = session.addParticipant('Joao');
    const maria = session.addParticipant('Maria');
    const lucas = session.addParticipant('Lucas');

    // Nota 1 paga por Joao (Picanha dividida pelos 3 -> 40 cada)
    session.addReceipt(
      new Receipt({
        id: 'rec_joao',
        title: 'Acougue',
        paidByParticipantId: joao.id,
        items: [
          new ReceiptItem({
            id: 'i1',
            lineNumber: 1,
            description: 'Picanha',
            totalPrice: Money.fromReais(120),
            claims: { [joao.id]: 1, [maria.id]: 1, [lucas.id]: 1 },
          }),
        ],
      }),
    );

    // Nota 2 paga por Maria (Heineken consumida apenas por Maria e Joao -> 20 cada)
    session.addReceipt(
      new Receipt({
        id: 'rec_maria',
        title: 'Bebidas',
        paidByParticipantId: maria.id,
        items: [
          new ReceiptItem({
            id: 'i2',
            lineNumber: 1,
            description: 'Heineken',
            totalPrice: Money.fromReais(40),
            claims: { [joao.id]: 1, [maria.id]: 1 },
          }),
        ],
      }),
    );

    session.addPixReceiver({
      name: 'Joao',
      pixKeyRaw: 'joao@pix.com',
      linkedParticipantId: joao.id,
    });
    session.addPixReceiver({
      name: 'Maria',
      pixKeyRaw: 'maria@pix.com',
      linkedParticipantId: maria.id,
    });

    const report = session.calculateSettlement();

    // Lucas só consumiu item da nota paga por Joao -> deve pagar apenas a Joao (não vê Pix da Maria)
    const lucasPayments = report.directPaymentsByParticipant.get(lucas.id) ?? [];
    expect(lucasPayments).toHaveLength(1);
    expect(lucasPayments[0].toName).toBe('Joao');
    expect(lucasPayments[0].amount.cents).toBe(4000);
    expect(lucasPayments[0].pixKeyFormatted).toBe('joao@pix.com');

    // Joao consumiu item da nota da Maria -> paga 20 para Maria (e não paga a si mesmo pela Nota 1)
    const joaoPayments = report.directPaymentsByParticipant.get(joao.id) ?? [];
    expect(joaoPayments).toHaveLength(1);
    expect(joaoPayments[0].toName).toBe('Maria');
    expect(joaoPayments[0].amount.cents).toBe(2000);

    // Maria consumiu item da nota do Joao -> paga 40 para Joao
    const mariaPayments = report.directPaymentsByParticipant.get(maria.id) ?? [];
    expect(mariaPayments).toHaveLength(1);
    expect(mariaPayments[0].toName).toBe('Joao');
    expect(mariaPayments[0].amount.cents).toBe(4000);
  });

  it('marks common items and auto-includes newly added participants', () => {
    const session = new ResenhaSession({ title: 'Churrasco Comum' });
    const joao = session.addParticipant('Joao');
    const maria = session.addParticipant('Maria');

    const receipt = new Receipt({
      id: 'r1',
      title: 'Mercado',
      paidByParticipantId: joao.id,
      items: [
        new ReceiptItem({
          id: 'i1',
          lineNumber: 1,
          description: 'Carvao',
          totalPrice: Money.fromReais(30),
        }),
      ],
    });
    session.addReceipt(receipt);

    session.findReceipt('r1')?.findItem('i1')?.toggleCommon(session.participants.map((p) => p.id));
    const commonItem = session.receipts[0].items[0];
    expect(commonItem.isCommon).toBe(true);
    expect(commonItem.allocationMode).toBe('by_consumers');
    expect(commonItem.isClaimedBy(joao.id)).toBe(true);
    expect(commonItem.isClaimedBy(maria.id)).toBe(true);

    // Novo participante adicionado depois entra automaticamente no item comum
    const lucas = session.addParticipant('Lucas');
    expect(session.receipts[0].items[0].isClaimedBy(lucas.id)).toBe(true);
    expect(session.receipts[0].items[0].computeShares().get(lucas.id)?.cents).toBe(1000);

    // Se alguem optar por sair do item comum, deixa de ser comum e mantem os demais
    session.findReceipt('r1')?.findItem('i1')?.toggleParticipantClaim(lucas.id);
    expect(session.receipts[0].items[0].isCommon).toBe(false);
    expect(session.receipts[0].items[0].isClaimedBy(lucas.id)).toBe(false);
    expect(session.receipts[0].items[0].isClaimedBy(joao.id)).toBe(true);
    expect(session.receipts[0].items[0].isClaimedBy(maria.id)).toBe(true);
  });
});
