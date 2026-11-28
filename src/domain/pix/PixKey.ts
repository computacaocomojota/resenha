export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'evp';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;

function isValidCpf(digits: string): boolean {
  if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i += 1) sum += Number(digits[i]) * (10 - i);
  let check1 = (sum * 10) % 11;
  if (check1 === 10) check1 = 0;
  if (check1 !== Number(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i += 1) sum += Number(digits[i]) * (11 - i);
  let check2 = (sum * 10) % 11;
  if (check2 === 10) check2 = 0;
  return check2 === Number(digits[10]);
}

function isValidCnpj(digits: string): boolean {
  if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return false;
  const calc = (len: number) => {
    const weights =
      len === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, idx) => acc + Number(digits[idx]) * w, 0);
    const mod = sum % 11;
    return mod < 2 ? 0 : 11 - mod;
  };
  return calc(12) === Number(digits[12]) && calc(13) === Number(digits[13]);
}

/**
 * Value Object representing and normalizing a Brazilian Pix key (CPF, CNPJ, Email, Phone, or EVP).
 */
export class PixKey {
  readonly raw: string;
  readonly normalized: string;
  readonly type: PixKeyType;

  private constructor(raw: string, normalized: string, type: PixKeyType) {
    this.raw = raw;
    this.normalized = normalized;
    this.type = type;
  }

  static parse(input: string): PixKey | null {
    const trimmed = input.trim();
    if (!trimmed) return null;

    if (UUID_REGEX.test(trimmed)) {
      return new PixKey(trimmed, trimmed.toLowerCase(), 'evp');
    }

    if (EMAIL_REGEX.test(trimmed)) {
      return new PixKey(trimmed, trimmed.toLowerCase(), 'email');
    }

    const digitsOnly = trimmed.replace(/\D/g, '');

    if (trimmed.startsWith('+') && digitsOnly.length >= 12 && digitsOnly.length <= 13) {
      return new PixKey(trimmed, `+${digitsOnly}`, 'phone');
    }

    if (digitsOnly.length === 14 && isValidCnpj(digitsOnly)) {
      return new PixKey(trimmed, digitsOnly, 'cnpj');
    }

    if (digitsOnly.length === 11) {
      // Distinguish CPF vs Brazilian mobile phone (DDD + 9 + 8 digits)
      if (isValidCpf(digitsOnly) && !trimmed.includes('(') && !trimmed.includes(' ')) {
        return new PixKey(trimmed, digitsOnly, 'cpf');
      }
      if (/^[1-9]{2}9\d{8}$/.test(digitsOnly) && (trimmed.includes('(') || trimmed.includes(' ') || !isValidCpf(digitsOnly))) {
        return new PixKey(trimmed, `+55${digitsOnly}`, 'phone');
      }
      if (isValidCpf(digitsOnly)) {
        return new PixKey(trimmed, digitsOnly, 'cpf');
      }
    }

    if (digitsOnly.length === 10 && /^[1-9]{2}\d{8}$/.test(digitsOnly)) {
      return new PixKey(trimmed, `+55${digitsOnly}`, 'phone');
    }

    if (digitsOnly.length === 13 && digitsOnly.startsWith('55')) {
      return new PixKey(trimmed, `+${digitsOnly}`, 'phone');
    }

    return null;
  }

  /**
   * Creates a PixKey even if strict checksum fails (useful when user types a custom/unverified key),
   * while classifying best-effort type for display.
   */
  static fromUserInput(input: string): PixKey {
    const parsed = PixKey.parse(input);
    if (parsed) return parsed;
    const trimmed = input.trim();
    const digits = trimmed.replace(/\D/g, '');
    if (trimmed.includes('@')) return new PixKey(trimmed, trimmed.toLowerCase(), 'email');
    if (digits.length >= 10 && digits.length <= 13 && !trimmed.includes('.')) {
      const normalized = digits.startsWith('55') && digits.length >= 12 ? `+${digits}` : `+55${digits}`;
      return new PixKey(trimmed, normalized, 'phone');
    }
    return new PixKey(trimmed, trimmed, 'evp');
  }

  get typeLabel(): string {
    switch (this.type) {
      case 'cpf':
        return 'CPF';
      case 'cnpj':
        return 'CNPJ';
      case 'email':
        return 'E-mail';
      case 'phone':
        return 'Celular';
      case 'evp':
        return 'Chave aleatória';
    }
  }
}
