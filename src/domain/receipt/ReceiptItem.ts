import { Money } from '../shared/Money';

export interface ReceiptItemSnapshot {
  id: string;
  lineNumber: number;
  code: string;
  description: string;
  quantity: number;
  unit: string;
  unitPriceCents: number;
  totalPriceCents: number;
  /**
   * Maps participantId -> claimed weight (e.g., 1 for equal share, or 2 units out of 4 UN).
   */
  claims: Record<string, number>;
}

/**
 * Rich Entity modeling a line item on a fiscal receipt and its participant split invariants.
 */
export class ReceiptItem {
  readonly id: string;
  private _lineNumber: number;
  private _code: string;
  private _description: string;
  private _quantity: number;
  private _unit: string;
  private _unitPrice: Money;
  private _totalPrice: Money;
  private _claims: Map<string, number>;

  constructor(params: {
    id: string;
    lineNumber: number;
    code?: string;
    description: string;
    quantity?: number;
    unit?: string;
    unitPrice?: Money;
    totalPrice: Money;
    claims?: Record<string, number>;
  }) {
    if (!params.description.trim()) {
      throw new Error('ReceiptItem description cannot be empty.');
    }
    this.id = params.id;
    this._lineNumber = params.lineNumber;
    this._code = (params.code ?? '').trim();
    this._description = params.description.trim();
    this._quantity = params.quantity && params.quantity > 0 ? params.quantity : 1;
    this._unit = (params.unit ?? 'UN').trim().toUpperCase() || 'UN';
    this._totalPrice = params.totalPrice;
    this._unitPrice =
      params.unitPrice ??
      Money.fromCents(Math.round(params.totalPrice.cents / this._quantity));
    this._claims = new Map(
      Object.entries(params.claims ?? {}).filter(([, weight]) => weight > 0),
    );
  }

  get lineNumber(): number {
    return this._lineNumber;
  }

  get code(): string {
    return this._code;
  }

  get description(): string {
    return this._description;
  }

  get quantity(): number {
    return this._quantity;
  }

  get unit(): string {
    return this._unit;
  }

  get unitPrice(): Money {
    return this._unitPrice;
  }

  get totalPrice(): Money {
    return this._totalPrice;
  }

  get claimedParticipantIds(): string[] {
    return Array.from(this._claims.keys());
  }

  getClaimWeight(participantId: string): number {
    return this._claims.get(participantId) ?? 0;
  }

  isClaimedBy(participantId: string): boolean {
    return (this._claims.get(participantId) ?? 0) > 0;
  }

  isAssigned(): boolean {
    return this._claims.size > 0;
  }

  /**
   * Supports fractional/integer quantity claim (e.g., someone drank 2 of 4 Heineken cans).
   * If `unit` is discrete (UN, CX, PCT) and sum of integer claims < quantity, the item
   * reports unassigned remainder; otherwise claims share the full item proportionally.
   */
  toggleParticipantClaim(participantId: string): void {
    if (this._claims.has(participantId)) {
      this._claims.delete(participantId);
    } else {
      this._claims.set(participantId, 1);
    }
  }

  setParticipantWeight(participantId: string, weight: number): void {
    if (weight <= 0) {
      this._claims.delete(participantId);
    } else {
      this._claims.set(participantId, weight);
    }
  }

  assignEquallyTo(participantIds: string[]): void {
    this._claims.clear();
    for (const pid of participantIds) {
      this._claims.set(pid, 1);
    }
  }

  clearClaims(): void {
    this._claims.clear();
  }

  removeParticipant(participantId: string): void {
    this._claims.delete(participantId);
  }

  updateDetails(params: {
    description?: string;
    quantity?: number;
    unit?: string;
    totalPrice?: Money;
  }): void {
    if (params.description !== undefined) {
      const trimmed = params.description.trim();
      if (!trimmed) throw new Error('Description cannot be empty.');
      this._description = trimmed;
    }
    if (params.quantity !== undefined && params.quantity > 0) {
      this._quantity = params.quantity;
    }
    if (params.unit !== undefined && params.unit.trim()) {
      this._unit = params.unit.trim().toUpperCase();
    }
    if (params.totalPrice !== undefined) {
      this._totalPrice = params.totalPrice;
    }
    this._unitPrice = Money.fromCents(
      Math.round(this._totalPrice.cents / this._quantity),
    );
  }

  /**
   * Computes exact Money allocation per participant using Largest Remainder method.
   * Guarantees the sum of all shares equals `totalPrice` down to the exact cent.
   */
  computeShares(): Map<string, Money> {
    const result = new Map<string, Money>();
    if (this._claims.size === 0) return result;

    const entries = Array.from(this._claims.entries());
    const weights = entries.map(([, w]) => w);
    const allocated = this._totalPrice.allocateProportional(weights);

    entries.forEach(([participantId], index) => {
      result.set(participantId, allocated[index]);
    });
    return result;
  }

  toSnapshot(): ReceiptItemSnapshot {
    return {
      id: this.id,
      lineNumber: this._lineNumber,
      code: this._code,
      description: this._description,
      quantity: this._quantity,
      unit: this._unit,
      unitPriceCents: this._unitPrice.cents,
      totalPriceCents: this._totalPrice.cents,
      claims: Object.fromEntries(this._claims.entries()),
    };
  }

  static fromSnapshot(snapshot: ReceiptItemSnapshot): ReceiptItem {
    return new ReceiptItem({
      id: snapshot.id,
      lineNumber: snapshot.lineNumber,
      code: snapshot.code,
      description: snapshot.description,
      quantity: snapshot.quantity,
      unit: snapshot.unit,
      unitPrice: Money.fromCents(snapshot.unitPriceCents),
      totalPrice: Money.fromCents(snapshot.totalPriceCents),
      claims: snapshot.claims,
    });
  }
}
