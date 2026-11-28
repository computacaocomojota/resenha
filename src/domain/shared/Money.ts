/**
 * Immutable Value Object representing Brazilian Real (BRL) currency in integer cents.
 * Eliminates IEEE-754 floating-point drift and guarantees exact cent reconciliation.
 */
export class Money {
  private readonly _cents: number;

  private constructor(cents: number) {
    if (!Number.isFinite(cents) || !Number.isInteger(cents)) {
      throw new Error(`Invalid integer cents value: ${cents}`);
    }
    this._cents = cents;
  }

  static zero(): Money {
    return new Money(0);
  }

  static fromCents(cents: number): Money {
    return new Money(Math.round(cents));
  }

  static fromReais(amount: number): Money {
    if (!Number.isFinite(amount)) {
      throw new Error(`Invalid BRL amount: ${amount}`);
    }
    return new Money(Math.round(amount * 100));
  }

  /**
   * Parses Brazilian ("1.234,56" / "35,92") or dot-decimal ("35.92") monetary text.
   */
  static parse(raw: string): Money | null {
    const cleaned = raw
      .replace(/R\$/gi, '')
      .replace(/[^\d.,-]/g, '')
      .trim();
    if (!cleaned) return null;

    const lastComma = cleaned.lastIndexOf(',');
    const lastDot = cleaned.lastIndexOf('.');

    let normalized = cleaned;
    if (lastComma > lastDot) {
      normalized = cleaned.replace(/\./g, '').replace(',', '.');
    } else if (lastDot > lastComma) {
      const decimals = cleaned.slice(lastDot + 1);
      if (decimals.length === 3 && lastComma === -1) {
        // Likely thousands separator in OCR (unlikely for prices, keep safe)
        normalized = cleaned.replace(/\./g, '');
      } else {
        normalized = cleaned.replace(/,/g, '');
      }
    }

    const parsed = Number.parseFloat(normalized);
    if (!Number.isFinite(parsed)) return null;
    return Money.fromReais(parsed);
  }

  get cents(): number {
    return this._cents;
  }

  get reais(): number {
    return this._cents / 100;
  }

  isZero(): boolean {
    return this._cents === 0;
  }

  isPositive(): boolean {
    return this._cents > 0;
  }

  isNegative(): boolean {
    return this._cents < 0;
  }

  abs(): Money {
    return new Money(Math.abs(this._cents));
  }

  add(other: Money): Money {
    return new Money(this._cents + other._cents);
  }

  subtract(other: Money): Money {
    return new Money(this._cents - other._cents);
  }

  multiply(factor: number): Money {
    return new Money(Math.round(this._cents * factor));
  }

  equals(other: Money): boolean {
    return this._cents === other._cents;
  }

  /**
   * Splits this Money evenly across `count` parts using Hamilton's Largest Remainder
   * so the sum of returned parts equals `this.cents` exactly.
   */
  allocateEvenly(count: number): Money[] {
    if (count <= 0) {
      throw new Error('Cannot allocate Money among zero or negative parts.');
    }
    const sign = this._cents < 0 ? -1 : 1;
    const absCents = Math.abs(this._cents);
    const base = Math.floor(absCents / count);
    const remainder = absCents % count;

    return Array.from({ length: count }, (_, idx) =>
      new Money(sign * (base + (idx < remainder ? 1 : 0))),
    );
  }

  /**
   * Splits this Money proportionally by weights using Hamilton's Largest Remainder method.
   */
  allocateProportional(weights: number[]): Money[] {
    if (weights.length === 0) {
      throw new Error('Weights array cannot be empty.');
    }
    const sanitized = weights.map((w) => Math.max(0, w));
    const totalWeight = sanitized.reduce((acc, w) => acc + w, 0);
    if (totalWeight <= 0) {
      return this.allocateEvenly(weights.length);
    }

    const sign = this._cents < 0 ? -1 : 1;
    const absCents = Math.abs(this._cents);

    const exactShares = sanitized.map((w) => (absCents * w) / totalWeight);
    const floors = exactShares.map((v) => Math.floor(v));
    let remaining = absCents - floors.reduce((acc, v) => acc + v, 0);

    const order = exactShares
      .map((v, idx) => ({ idx, frac: v - floors[idx] }))
      .sort((a, b) => b.frac - a.frac);

    for (let i = 0; i < remaining; i += 1) {
      floors[order[i % order.length].idx] += 1;
    }

    return floors.map((c) => new Money(sign * c));
  }

  formatBrl(): string {
    return (this._cents / 100).toLocaleString('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    });
  }

  formatEmvAmount(): string {
    return (this._cents / 100).toFixed(2);
  }

  static sum(values: Money[]): Money {
    return values.reduce((acc, v) => acc.add(v), Money.zero());
  }
}
