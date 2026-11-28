import { Money } from '../shared/Money';
import { ReceiptItem, type ReceiptItemSnapshot } from './ReceiptItem';

export interface ReceiptSnapshot {
  id: string;
  title: string;
  storeName: string;
  cnpj?: string;
  issuedAt?: string;
  accessKey44?: string;
  declaredTotalCents: number;
  extraFeeCents: number;
  discountCents: number;
  paidByParticipantId?: string;
  rawOcrText?: string;
  thumbnailDataUrl?: string;
  items: ReceiptItemSnapshot[];
}

/**
 * Aggregate Root representing one fiscal receipt (NFC-e / Cupom Fiscal) and its items.
 */
export class Receipt {
  readonly id: string;
  private _title: string;
  private _storeName: string;
  private _cnpj?: string;
  private _issuedAt?: string;
  private _accessKey44?: string;
  private _declaredTotal: Money;
  private _extraFee: Money;
  private _discount: Money;
  private _paidByParticipantId?: string;
  private _rawOcrText?: string;
  private _thumbnailDataUrl?: string;
  private _items: ReceiptItem[];

  constructor(params: {
    id: string;
    title: string;
    storeName?: string;
    cnpj?: string;
    issuedAt?: string;
    accessKey44?: string;
    declaredTotal?: Money;
    extraFee?: Money;
    discount?: Money;
    paidByParticipantId?: string;
    rawOcrText?: string;
    thumbnailDataUrl?: string;
    items?: ReceiptItem[];
  }) {
    this.id = params.id;
    this._title = params.title.trim() || 'Nota Fiscal';
    this._storeName = (params.storeName ?? '').trim() || this._title;
    this._cnpj = params.cnpj;
    this._issuedAt = params.issuedAt;
    this._accessKey44 = params.accessKey44;
    this._items = params.items ?? [];
    this._extraFee = params.extraFee ?? Money.zero();
    this._discount = params.discount ?? Money.zero();
    this._declaredTotal =
      params.declaredTotal ?? this.itemsSubtotal().add(this._extraFee).subtract(this._discount);
    this._paidByParticipantId = params.paidByParticipantId;
    this._rawOcrText = params.rawOcrText;
    this._thumbnailDataUrl = params.thumbnailDataUrl;
  }

  get title(): string {
    return this._title;
  }

  get storeName(): string {
    return this._storeName;
  }

  get cnpj(): string | undefined {
    return this._cnpj;
  }

  get issuedAt(): string | undefined {
    return this._issuedAt;
  }

  get accessKey44(): string | undefined {
    return this._accessKey44;
  }

  get declaredTotal(): Money {
    return this._declaredTotal;
  }

  get extraFee(): Money {
    return this._extraFee;
  }

  get discount(): Money {
    return this._discount;
  }

  get paidByParticipantId(): string | undefined {
    return this._paidByParticipantId;
  }

  get rawOcrText(): string | undefined {
    return this._rawOcrText;
  }

  get thumbnailDataUrl(): string | undefined {
    return this._thumbnailDataUrl;
  }

  get items(): readonly ReceiptItem[] {
    return this._items;
  }

  itemsSubtotal(): Money {
    return Money.sum(this._items.map((item) => item.totalPrice));
  }

  grandTotal(): Money {
    const computed = this.itemsSubtotal().add(this._extraFee).subtract(this._discount);
    return computed.isNegative() ? Money.zero() : computed;
  }

  assignedSubtotal(): Money {
    return Money.sum(
      this._items.filter((i) => i.isAssigned()).map((i) => i.totalPrice),
    );
  }

  unassignedSubtotal(): Money {
    return Money.sum(
      this._items.filter((i) => !i.isAssigned()).map((i) => i.totalPrice),
    );
  }

  /**
   * Difference between declared receipt total (from OCR) and computed items total.
   * Non-zero helps warn the user to review an OCR-missed line item.
   */
  discrepancy(): Money {
    if (this._declaredTotal.isZero()) return Money.zero();
    return this._declaredTotal.subtract(this.grandTotal());
  }

  setPaidBy(participantId: string | undefined): void {
    this._paidByParticipantId = participantId;
  }

  setDeclaredTotal(total: Money): void {
    this._declaredTotal = total;
  }

  setStoreName(name: string): void {
    this._storeName = name;
    this._title = name;
  }

  setAdjustments(extraFee: Money, discount: Money): void {
    this._extraFee = extraFee.isNegative() ? Money.zero() : extraFee;
    this._discount = discount.isNegative() ? Money.zero() : discount;
  }

  addItem(item: ReceiptItem): void {
    this._items.push(item);
  }

  removeItem(itemId: string): void {
    this._items = this._items.filter((item) => item.id !== itemId);
  }

  findItem(itemId: string): ReceiptItem | undefined {
    return this._items.find((item) => item.id === itemId);
  }

  removeParticipantFromAllItems(participantId: string): void {
    for (const item of this._items) {
      item.removeParticipant(participantId);
    }
  }

  assignUnassignedEqually(participantIds: string[]): void {
    if (participantIds.length === 0) return;
    for (const item of this._items) {
      if (!item.isAssigned()) {
        item.assignEquallyTo(participantIds);
      }
    }
  }

  /**
   * Computes each participant's total owed on this receipt, including proportional
   * distribution of extra fees (e.g. 10% service, delivery) and discounts.
   */
  computeParticipantTotals(): Map<string, Money> {
    const totals = new Map<string, Money>();

    for (const item of this._items) {
      const shares = item.computeShares();
      for (const [pid, share] of shares.entries()) {
        totals.set(pid, (totals.get(pid) ?? Money.zero()).add(share));
      }
    }

    const participantEntries = Array.from(totals.entries());
    if (participantEntries.length === 0) return totals;

    const weights = participantEntries.map(([, amount]) => amount.cents);
    if (this._extraFee.isPositive()) {
      const extraAllocated = this._extraFee.allocateProportional(weights);
      participantEntries.forEach(([pid], idx) => {
        totals.set(pid, (totals.get(pid) ?? Money.zero()).add(extraAllocated[idx]));
      });
    }

    if (this._discount.isPositive()) {
      const discountAllocated = this._discount.allocateProportional(weights);
      participantEntries.forEach(([pid], idx) => {
        const next = (totals.get(pid) ?? Money.zero()).subtract(discountAllocated[idx]);
        totals.set(pid, next.isNegative() ? Money.zero() : next);
      });
    }

    return totals;
  }

  toSnapshot(): ReceiptSnapshot {
    return {
      id: this.id,
      title: this._title,
      storeName: this._storeName,
      cnpj: this._cnpj,
      issuedAt: this._issuedAt,
      accessKey44: this._accessKey44,
      declaredTotalCents: this._declaredTotal.cents,
      extraFeeCents: this._extraFee.cents,
      discountCents: this._discount.cents,
      paidByParticipantId: this._paidByParticipantId,
      rawOcrText: this._rawOcrText,
      thumbnailDataUrl: this._thumbnailDataUrl,
      items: this._items.map((item) => item.toSnapshot()),
    };
  }

  static fromSnapshot(snapshot: ReceiptSnapshot): Receipt {
    return new Receipt({
      id: snapshot.id,
      title: snapshot.title,
      storeName: snapshot.storeName,
      cnpj: snapshot.cnpj,
      issuedAt: snapshot.issuedAt,
      accessKey44: snapshot.accessKey44,
      declaredTotal: Money.fromCents(snapshot.declaredTotalCents),
      extraFee: Money.fromCents(snapshot.extraFeeCents),
      discount: Money.fromCents(snapshot.discountCents),
      paidByParticipantId: snapshot.paidByParticipantId,
      rawOcrText: snapshot.rawOcrText,
      thumbnailDataUrl: snapshot.thumbnailDataUrl,
      items: snapshot.items.map((i) => ReceiptItem.fromSnapshot(i)),
    });
  }
}
