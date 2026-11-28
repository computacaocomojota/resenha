import { PixKey } from '../pix/PixKey';
import { PixReceiver, type PixReceiverSnapshot } from '../pix/PixReceiver';
import { Receipt, type ReceiptSnapshot } from '../receipt/Receipt';
import { Participant, type ParticipantSnapshot } from './Participant';
import { SettlementCalculator, type SettlementReport } from './SettlementCalculator';

export type SplitMode = 'self_select' | 'admin_assign';

export interface ResenhaSessionSnapshot {
  version: 1;
  id: string;
  title: string;
  mode: SplitMode;
  activeParticipantId: string | null;
  participants: ParticipantSnapshot[];
  receipts: ReceiptSnapshot[];
  pixReceivers: PixReceiverSnapshot[];
  updatedAt: string;
}

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Root Aggregate coordinating participants, receipts, split mode, and Pix receivers.
 */
export class ResenhaSession {
  readonly id: string;
  private _title: string;
  private _mode: SplitMode;
  private _activeParticipantId: string | null;
  private _participants: Participant[];
  private _receipts: Receipt[];
  private _pixReceivers: PixReceiver[];
  private _updatedAt: string;

  constructor(params?: Partial<ResenhaSessionSnapshot>) {
    this.id = params?.id ?? generateId('resenha');
    this._title = params?.title?.trim() || 'Resenha da Galera';
    this._mode = params?.mode ?? 'self_select';
    this._participants = (params?.participants ?? []).map((p) => Participant.fromSnapshot(p));
    this._receipts = (params?.receipts ?? []).map((r) => Receipt.fromSnapshot(r));
    this._pixReceivers = (params?.pixReceivers ?? []).map((rx) => PixReceiver.fromSnapshot(rx));
    this._activeParticipantId =
      params?.activeParticipantId ?? this._participants[0]?.id ?? null;
    this._updatedAt = params?.updatedAt ?? new Date().toISOString();
  }

  get title(): string {
    return this._title;
  }

  get mode(): SplitMode {
    return this._mode;
  }

  get activeParticipantId(): string | null {
    return this._activeParticipantId;
  }

  get participants(): readonly Participant[] {
    return this._participants;
  }

  get receipts(): readonly Receipt[] {
    return this._receipts;
  }

  get pixReceivers(): readonly PixReceiver[] {
    return this._pixReceivers;
  }

  get updatedAt(): string {
    return this._updatedAt;
  }

  private touch(): void {
    this._updatedAt = new Date().toISOString();
  }

  setTitle(title: string): void {
    this._title = title;
    this.touch();
  }

  renameParticipant(participantId: string, newName: string): void {
    const participant = this._participants.find((p) => p.id === participantId);
    if (!participant) return;
    participant.rename(newName);
    this.touch();
  }

  setMode(mode: SplitMode): void {
    this._mode = mode;
    if (!this._activeParticipantId && this._participants.length > 0) {
      this._activeParticipantId = this._participants[0].id;
    }
    this.touch();
  }

  setActiveParticipant(participantId: string | null): void {
    this._activeParticipantId = participantId;
    this.touch();
  }

  addParticipant(name: string): Participant {
    const trimmed = name.trim();
    if (!trimmed) {
      throw new Error('Nome do participante não pode ser vazio.');
    }
    const existing = this._participants.find(
      (p) => p.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (existing) {
      return existing;
    }
    const participant = new Participant({
      id: generateId('part'),
      name: trimmed,
      colorIndex: this._participants.length,
    });
    this._participants.push(participant);
    if (!this._activeParticipantId) {
      this._activeParticipantId = participant.id;
    }
    this.syncCommonItems();
    this.touch();
    return participant;
  }

  private syncCommonItems(): void {
    const allIds = this._participants.map((p) => p.id);
    for (const receipt of this._receipts) {
      for (const item of receipt.items) {
        if (item.isCommon) {
          item.markAsCommon(allIds);
        }
      }
    }
  }

  addParticipantsBulk(namesCsv: string): Participant[] {
    const names = namesCsv
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return names.map((n) => this.addParticipant(n));
  }

  removeParticipant(participantId: string): void {
    this._participants = this._participants.filter((p) => p.id !== participantId);
    for (const receipt of this._receipts) {
      receipt.removeParticipantFromAllItems(participantId);
      if (receipt.paidByParticipantId === participantId) {
        receipt.setPaidBy(undefined);
      }
    }
    for (const receiver of this._pixReceivers) {
      if (receiver.linkedParticipantId === participantId) {
        receiver.updateDetails({ linkedParticipantId: undefined });
      }
    }
    if (this._activeParticipantId === participantId) {
      this._activeParticipantId = this._participants[0]?.id ?? null;
    }
    this.touch();
  }

  addReceipt(receipt: Receipt): void {
    this._receipts.push(receipt);
    this.touch();
  }

  removeReceipt(receiptId: string): void {
    this._receipts = this._receipts.filter((r) => r.id !== receiptId);
    this.touch();
  }

  findReceipt(receiptId: string): Receipt | undefined {
    return this._receipts.find((r) => r.id === receiptId);
  }

  assignAllUnassignedEqually(): void {
    const ids = this._participants.map((p) => p.id);
    for (const receipt of this._receipts) {
      receipt.assignUnassignedEqually(ids);
    }
    this.touch();
  }

  addPixReceiver(params: {
    name: string;
    pixKeyRaw: string;
    city?: string;
    linkedParticipantId?: string;
  }): PixReceiver {
    const receiver = new PixReceiver({
      id: generateId('pix'),
      name: params.name,
      pixKey: PixKey.fromUserInput(params.pixKeyRaw),
      city: params.city,
      linkedParticipantId: params.linkedParticipantId,
      rule: this._pixReceivers.length === 0 ? 'by_paid_receipts' : 'equal_share',
      percentage: 50,
    });
    this._pixReceivers.push(receiver);
    this.touch();
    return receiver;
  }

  removePixReceiver(receiverId: string): void {
    this._pixReceivers = this._pixReceivers.filter((r) => r.id !== receiverId);
    this.touch();
  }

  calculateSettlement(): SettlementReport {
    return SettlementCalculator.calculate({
      participants: this._participants,
      receipts: this._receipts,
      pixReceivers: this._pixReceivers,
      sessionTitle: this._title,
    });
  }

  toSnapshot(): ResenhaSessionSnapshot {
    return {
      version: 1,
      id: this.id,
      title: this._title,
      mode: this._mode,
      activeParticipantId: this._activeParticipantId,
      participants: this._participants.map((p) => p.toSnapshot()),
      receipts: this._receipts.map((r) => r.toSnapshot()),
      pixReceivers: this._pixReceivers.map((rx) => rx.toSnapshot()),
      updatedAt: this._updatedAt,
    };
  }

  static fromSnapshot(snapshot: ResenhaSessionSnapshot): ResenhaSession {
    return new ResenhaSession(snapshot);
  }
}
