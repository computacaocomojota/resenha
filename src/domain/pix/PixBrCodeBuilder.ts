import { Money } from '../shared/Money';
import { PixKey } from './PixKey';

function sanitizeAscii(input: string, maxLength: number): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 .\-/@_]/g, '')
    .trim()
    .slice(0, maxLength);
}

function tlv(id: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${id}${len}${value}`;
}

/**
 * Computes CRC-16/CCITT-FALSE (polynomial 0x1021, initial value 0xFFFF)
 * required by Banco Central do Brasil Pix BR Code specification.
 */
export function computeCrc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i += 1) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Builder Pattern for EMV QRCPS-MPM Pix "Copia e Cola" payloads.
 */
export class PixBrCodeBuilder {
  private key = '';
  private merchantName = 'RESENHA';
  private merchantCity = 'BRASIL';
  private amount: Money | null = null;
  private txId = 'RESENHA01';
  private description = '';

  withPixKey(pixKey: PixKey | string): this {
    this.key = typeof pixKey === 'string' ? pixKey.trim() : pixKey.normalized;
    return this;
  }

  withReceiverName(name: string): this {
    const clean = sanitizeAscii(name.toUpperCase(), 25);
    this.merchantName = clean || 'RESENHA';
    return this;
  }

  withCity(city: string): this {
    const clean = sanitizeAscii(city.toUpperCase(), 15);
    this.merchantCity = clean || 'BRASIL';
    return this;
  }

  withAmount(amount: Money): this {
    this.amount = amount.isPositive() ? amount : null;
    return this;
  }

  withTxId(txId: string): this {
    const clean = sanitizeAscii(txId, 25).replace(/[^A-Za-z0-9]/g, '');
    this.txId = clean || '***';
    return this;
  }

  withDescription(description: string): this {
    this.description = sanitizeAscii(description, 40);
    return this;
  }

  build(): string {
    if (!this.key) {
      throw new Error('Cannot build Pix BR Code without a Pix key.');
    }

    const gui = tlv('00', 'br.gov.bcb.pix');
    const keyField = tlv('01', this.key);
    const descField = this.description ? tlv('02', this.description) : '';
    const merchantAccountInfo = tlv('26', `${gui}${keyField}${descField}`);

    const parts = [
      tlv('00', '01'), // Payload Format Indicator
      merchantAccountInfo,
      tlv('52', '0000'), // Merchant Category Code
      tlv('53', '986'), // Currency BRL (ISO 4217)
      ...(this.amount ? [tlv('54', this.amount.formatEmvAmount())] : []),
      tlv('58', 'BR'),
      tlv('59', this.merchantName),
      tlv('60', this.merchantCity),
      tlv('62', tlv('05', this.txId)),
    ];

    const bodyWithoutCrc = `${parts.join('')}6304`;
    const crc = computeCrc16Ccitt(bodyWithoutCrc);
    return `${bodyWithoutCrc}${crc}`;
  }
}
