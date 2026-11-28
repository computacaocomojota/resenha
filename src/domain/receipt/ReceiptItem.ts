import { Money } from '../shared/Money';

export type ItemAllocationMode = 'by_consumers' | 'by_quantity';

export interface ReceiptItemSnapshot {
  id: string;
  lineNumber: number;
  code: string;
  description: string;
  quantity: number;
  unit: string;
  unitPriceCents: number;
  totalPriceCents: number;
  needsReview?: boolean;
  isCommon?: boolean;
  allocationMode?: ItemAllocationMode;
  /**
   * Maps participantId -> claimed units (in 'by_quantity' mode) or share weight (in 'by_consumers' mode).
   */
  claims: Record<string, number>;
}

const DISCRETE_UNITS = new Set(['UN', 'CX', 'PCT', 'L', 'FD', 'GF', 'LT']);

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
  private _needsReview: boolean;
  private _isCommon: boolean;
  private _allocationMode: ItemAllocationMode;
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
    needsReview?: boolean;
    isCommon?: boolean;
    allocationMode?: ItemAllocationMode;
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
    this._needsReview = params.needsReview ?? false;
    this._isCommon = params.isCommon ?? false;
    this._allocationMode =
      this._isCommon
        ? 'by_consumers'
        : (params.allocationMode ??
          (ReceiptItem.supportsDiscreteLimit(this._quantity, this._unit)
            ? 'by_quantity'
            : 'by_consumers'));
    this._claims = new Map(
      Object.entries(params.claims ?? {}).filter(([, weight]) => weight > 0),
    );
  }

  private static supportsDiscreteLimit(quantity: number, unit: string): boolean {
    const cleanUnit = unit.trim().toUpperCase();
    return (
      DISCRETE_UNITS.has(cleanUnit) &&
      quantity > 1 &&
      Math.abs(quantity - Math.round(quantity)) < 0.001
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

  get needsReview(): boolean {
    return this._needsReview;
  }

  get isCommon(): boolean {
    return this._isCommon;
  }

  get allocationMode(): ItemAllocationMode {
    return this._allocationMode;
  }

  get maxQuantityLimit(): number {
    return Math.max(1, Math.round(this._quantity * 1000) / 1000);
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

  totalClaimedQuantity(): number {
    let sum = 0;
    for (const val of this._claims.values()) {
      sum += val;
    }
    return Math.round(sum * 1000) / 1000;
  }

  remainingQuantity(): number {
    if (this._allocationMode !== 'by_quantity') return 0;
    return Math.max(0, Math.round((this.maxQuantityLimit - this.totalClaimedQuantity()) * 1000) / 1000);
  }

  canIncrementQuantity(): boolean {
    if (this._allocationMode === 'by_consumers') return true;
    return this.remainingQuantity() >= 0.001;
  }

  setAllocationMode(mode: ItemAllocationMode): void {
    if (this._allocationMode === mode) return;
    this._allocationMode = mode;

    if (mode === 'by_consumers') {
      // Preserve who consumed, normalize weights to 1 so total is divided among consumers
      for (const pid of this._claims.keys()) {
        this._claims.set(pid, 1);
      }
      return;
    }

    this._isCommon = false;

    // Switching to 'by_quantity': clamp existing claims so total <= maxQuantityLimit
    let budget = this.maxQuantityLimit;
    for (const [pid, weight] of Array.from(this._claims.entries())) {
      if (budget <= 0) {
        this._claims.delete(pid);
        continue;
      }
      const clamped = Math.min(Math.max(1, Math.round(weight)), budget);
      this._claims.set(pid, clamped);
      budget = Math.round((budget - clamped) * 1000) / 1000;
    }
  }

  markAsCommon(participantIds: readonly string[]): void {
    this._isCommon = true;
    this._allocationMode = 'by_consumers';
    this._claims.clear();
    for (const pid of participantIds) {
      this._claims.set(pid, 1);
    }
  }

  unmarkCommon(): void {
    this._isCommon = false;
  }

  toggleCommon(participantIds: readonly string[]): void {
    if (this._isCommon) {
      this._isCommon = false;
      this._claims.clear();
    } else {
      this.markAsCommon(participantIds);
    }
  }

  /**
   * Toggles a participant on this item.
   * In 'by_quantity' mode, respects the item's maximum quantity limit (`maxQuantityLimit`).
   */
  toggleParticipantClaim(participantId: string): void {
    this._isCommon = false;
    if (this._claims.has(participantId)) {
      this._claims.delete(participantId);
      return;
    }

    if (this._allocationMode === 'by_quantity') {
      const rem = this.remainingQuantity();
      if (rem <= 0) {
        // Limit reached: do not silently exceed item quantity
        return;
      }
      const step = rem >= 1 ? 1 : rem;
      this._claims.set(participantId, step);
      return;
    }

    this._claims.set(participantId, 1);
  }

  /**
   * Sets a participant's claimed quantity/weight.
   * In 'by_quantity' mode, enforces the invariant: sum(all claims) <= this.maxQuantityLimit.
   */
  setParticipantWeight(participantId: string, weight: number): void {
    this._isCommon = false;
    if (weight <= 0) {
      this._claims.delete(participantId);
      return;
    }

    if (this._allocationMode === 'by_quantity') {
      const current = this._claims.get(participantId) ?? 0;
      const maxAllowedForParticipant =
        Math.round((current + this.remainingQuantity()) * 1000) / 1000;
      const clamped = Math.min(weight, maxAllowedForParticipant);
      if (clamped <= 0) {
        this._claims.delete(participantId);
      } else {
        this._claims.set(participantId, Math.round(clamped * 1000) / 1000);
      }
      return;
    }

    this._claims.set(participantId, weight);
  }

  assignEquallyTo(participantIds: string[]): void {
    this._allocationMode = 'by_consumers';
    this._claims.clear();
    for (const pid of participantIds) {
      this._claims.set(pid, 1);
    }
  }

  clearClaims(): void {
    this._isCommon = false;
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
      if (params.totalPrice.isPositive()) {
        this._needsReview = false;
      }
    }
    this._unitPrice = Money.fromCents(
      Math.round(this._totalPrice.cents / this._quantity),
    );
    // Re-enforce quantity cap if quantity shrank while in 'by_quantity' mode
    if (this._allocationMode === 'by_quantity') {
      let budget = this.maxQuantityLimit;
      for (const [pid, w] of Array.from(this._claims.entries())) {
        if (budget <= 0) {
          this._claims.delete(pid);
        } else if (w > budget) {
          this._claims.set(pid, budget);
          budget = 0;
        } else {
          budget = Math.round((budget - w) * 1000) / 1000;
        }
      }
    }
  }

  /**
   * Computes exact Money allocation per participant using Largest Remainder method.
   * - In 'by_consumers' mode: divides 100% of `totalPrice` across all selected consumers.
   * - In 'by_quantity' mode: bills only claimed units (up to `quantity`) and leaves
   *   unclaimed units in `unassignedAmount()` until all units are claimed or switched to 'by_consumers'.
   */
  computeShares(): Map<string, Money> {
    const result = new Map<string, Money>();
    if (this._claims.size === 0) return result;

    const entries = Array.from(this._claims.entries());
    const weights = entries.map(([, w]) => w);

    let poolToAllocate = this._totalPrice;
    if (this._allocationMode === 'by_quantity') {
      const totalClaimed = this.totalClaimedQuantity();
      if (totalClaimed < this.maxQuantityLimit - 0.0005) {
        const fraction = Math.min(1, totalClaimed / this.maxQuantityLimit);
        poolToAllocate = Money.fromCents(Math.round(this._totalPrice.cents * fraction));
      }
    }

    const allocated = poolToAllocate.allocateProportional(weights);
    entries.forEach(([participantId], index) => {
      result.set(participantId, allocated[index]);
    });
    return result;
  }

  assignedAmount(): Money {
    return Money.sum(Array.from(this.computeShares().values()));
  }

  unassignedAmount(): Money {
    const rem = this._totalPrice.subtract(this.assignedAmount());
    return rem.isNegative() ? Money.zero() : rem;
  }

  isFullyAssigned(): boolean {
    if (!this.isAssigned()) return false;
    if (this._allocationMode === 'by_consumers') return true;
    return this.remainingQuantity() < 0.001;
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
      needsReview: this._needsReview,
      isCommon: this._isCommon,
      allocationMode: this._allocationMode,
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
      needsReview: snapshot.needsReview,
      isCommon: snapshot.isCommon,
      allocationMode: snapshot.allocationMode,
      claims: snapshot.claims,
    });
  }
}
