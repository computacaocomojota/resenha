import { Money } from '../shared/Money';
import { PixKey } from './PixKey';

export type PixReceiverRule = 'by_paid_receipts' | 'equal_share' | 'percentage' | 'fixed_amount';

export interface PixReceiverSnapshot {
  id: string;
  name: string;
  pixKeyRaw: string;
  city: string;
  linkedParticipantId?: string;
  rule: PixReceiverRule;
  percentage?: number;
  fixedAmountCents?: number;
}

/**
 * Rich Entity representing someone receiving Pix transfers at the end of the resenha.
 */
export class PixReceiver {
  readonly id: string;
  private _name: string;
  private _pixKey: PixKey;
  private _city: string;
  private _linkedParticipantId?: string;
  private _rule: PixReceiverRule;
  private _percentage: number;
  private _fixedAmount: Money;

  constructor(params: {
    id: string;
    name: string;
    pixKey: PixKey;
    city?: string;
    linkedParticipantId?: string;
    rule?: PixReceiverRule;
    percentage?: number;
    fixedAmount?: Money;
  }) {
    if (!params.name.trim()) {
      throw new Error('PixReceiver name cannot be empty.');
    }
    this.id = params.id;
    this._name = params.name.trim();
    this._pixKey = params.pixKey;
    this._city = (params.city ?? 'Brasil').trim() || 'Brasil';
    this._linkedParticipantId = params.linkedParticipantId;
    this._rule = params.rule ?? 'by_paid_receipts';
    this._percentage = Math.max(0, Math.min(100, params.percentage ?? 100));
    this._fixedAmount = params.fixedAmount ?? Money.zero();
  }

  get name(): string {
    return this._name;
  }

  get pixKey(): PixKey {
    return this._pixKey;
  }

  get city(): string {
    return this._city;
  }

  get linkedParticipantId(): string | undefined {
    return this._linkedParticipantId;
  }

  get rule(): PixReceiverRule {
    return this._rule;
  }

  get percentage(): number {
    return this._percentage;
  }

  get fixedAmount(): Money {
    return this._fixedAmount;
  }

  updateDetails(params: {
    name?: string;
    pixKeyRaw?: string;
    city?: string;
    linkedParticipantId?: string;
    rule?: PixReceiverRule;
    percentage?: number;
    fixedAmount?: Money;
  }): void {
    if (params.name !== undefined) {
      const trimmed = params.name.trim();
      if (!trimmed) throw new Error('PixReceiver name cannot be empty.');
      this._name = trimmed;
    }
    if (params.pixKeyRaw !== undefined) {
      this._pixKey = PixKey.fromUserInput(params.pixKeyRaw);
    }
    if (params.city !== undefined) {
      this._city = params.city.trim() || 'Brasil';
    }
    if ('linkedParticipantId' in params) {
      this._linkedParticipantId = params.linkedParticipantId;
    }
    if (params.rule !== undefined) {
      this._rule = params.rule;
    }
    if (params.percentage !== undefined) {
      this._percentage = Math.max(0, Math.min(100, params.percentage));
    }
    if (params.fixedAmount !== undefined) {
      this._fixedAmount = params.fixedAmount;
    }
  }

  toSnapshot(): PixReceiverSnapshot {
    return {
      id: this.id,
      name: this._name,
      pixKeyRaw: this._pixKey.raw,
      city: this._city,
      linkedParticipantId: this._linkedParticipantId,
      rule: this._rule,
      percentage: this._percentage,
      fixedAmountCents: this._fixedAmount.cents,
    };
  }

  static fromSnapshot(snapshot: PixReceiverSnapshot): PixReceiver {
    return new PixReceiver({
      id: snapshot.id,
      name: snapshot.name,
      pixKey: PixKey.fromUserInput(snapshot.pixKeyRaw),
      city: snapshot.city,
      linkedParticipantId: snapshot.linkedParticipantId,
      rule: snapshot.rule,
      percentage: snapshot.percentage,
      fixedAmount: Money.fromCents(snapshot.fixedAmountCents ?? 0),
    });
  }
}
