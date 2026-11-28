import { Money } from '../../domain/shared/Money';
import { ReceiptNormalizer } from './ReceiptNormalizer';

export interface ParsedReceiptItemDraft {
  lineNumber: number;
  code: string;
  description: string;
  quantity: number;
  unit: string;
  unitPriceCents: number;
  totalPriceCents: number;
  confidence: 'high' | 'medium';
  needsReview: boolean;
}

export interface ParsedReceiptDraft {
  storeName: string;
  cnpj?: string;
  issuedAt?: string;
  accessKey44?: string;
  declaredTotalCents: number;
  items: ParsedReceiptItemDraft[];
  warnings: string[];
  strategyUsed: string;
}

export interface ReceiptParserStrategy {
  readonly name: string;
  parse(rawText: string): ParsedReceiptDraft | null;
}

function normalizeOcrDigits(raw: string): string {
  return raw
    .replace(/[Oo]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/[Zz]/g, '2')
    .replace(/[Ss]/g, '5')
    .replace(/[Bb]/g, '8');
}

function stripLeadingBorderNoise(line: string): string {
  return line.replace(/^[|[\].,:;•\-–—]+\s*/, '').trim();
}

function parsePriceToken(token: string): Money | null {
  const cleaned = token
    .replace(/[Oo]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/[bB]/g, '6')
    .replace(/[^\d.,]/g, '');

  const match = cleaned.match(/^(\d{1,5})[.,](\d{2})$/);
  if (!match) return null;
  const cents = Number.parseInt(match[1], 10) * 100 + Number.parseInt(match[2], 10);
  return Number.isFinite(cents) && cents > 0 ? Money.fromCents(cents) : null;
}

function extractMoneyCandidates(line: string): Money[] {
  // Strip tax rate patterns like T20,50%, T25,00%, or 3-decimal OCR tax codes like 120,508
  // without stripping 2-decimal prices in the 100..199 range (e.g. 103,63 or 194,90).
  const withoutTax = line
    .replace(/\b[TI1]?\d{1,2}[.,]\d{2,3}%/gi, ' ')
    .replace(/\bT\d{1,2}[.,]\d{2,3}%?/gi, ' ')
    .replace(/\b1\d{2}[.,]\d{3}\b/g, ' ')
    .replace(/\b\d{1,2}[.,]\d{2}%/g, ' ');

  const tokens = withoutTax.match(/[0-9OoIl]{1,4}[.,][0-9OoIl]{2}\b/g) ?? [];
  const results: Money[] = [];
  for (const tok of tokens) {
    if (!/\d/.test(tok)) continue;
    const money = parsePriceToken(tok);
    if (money) results.push(money);
  }
  return results;
}

function extractStoreMetadata(lines: string[]): {
  storeName: string;
  cnpj?: string;
  issuedAt?: string;
  accessKey44?: string;
  declaredTotalCents: number;
} {
  let storeName = 'Nota Fiscal';
  let cnpj: string | undefined;
  let issuedAt: string | undefined;
  let accessKey44: string | undefined;
  let declaredTotalCents = 0;

  for (const line of lines.slice(0, 10)) {
    const upper = line.toUpperCase();
    if (/ATAKAR[EF]J[O0D)\]]?/i.test(upper)) {
      storeName = ReceiptNormalizer.normalizeStoreName(line);
      break;
    }
    if (
      line.length > 6 &&
      !upper.includes('CNPJ') &&
      !upper.includes('DOCUMENTO') &&
      !upper.includes('AV.') &&
      !upper.includes('RUA') &&
      !/^NOTA\s+\d+/i.test(upper) &&
      !/^\d+$/.test(line.replace(/\W/g, ''))
    ) {
      if (storeName === 'Nota Fiscal' && /[A-Z]{4,}/.test(upper)) {
        storeName = ReceiptNormalizer.normalizeStoreName(line);
      }
    }
  }

  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx];
    if (!cnpj) {
      const cnpjMatch = line.match(/\d{2}[.,]\d{3}[.,]\d{3}\/\d{4}-\d{2}/);
      if (cnpjMatch) cnpj = cnpjMatch[0];
    }
    if (!issuedAt) {
      const dateMatch = line.match(/(\d{2}\/\d{2}\/20\d{2})/);
      if (dateMatch) issuedAt = dateMatch[1];
    }
    const upper = line.toUpperCase();
    if (
      upper.includes('VALOR TOTAL') ||
      upper.includes('VALOR A PAGAR') ||
      upper.includes('TOTAL CONFERIDO') ||
      upper.includes('UALOR TOTAL') ||
      upper.includes('URLOR TOTAL')
    ) {
      const prices = extractMoneyCandidates(line);
      const nextPrices =
        prices.length === 0 && idx + 1 < lines.length
          ? extractMoneyCandidates(lines[idx + 1])
          : [];
      const allPrices = prices.length > 0 ? prices : nextPrices;
      if (allPrices.length > 0) {
        const candidate = allPrices[allPrices.length - 1].cents;
        if (candidate > declaredTotalCents) {
          declaredTotalCents = candidate;
        }
      }
    }
    const compactDigits = normalizeOcrDigits(line).replace(/\D/g, '');
    if (!accessKey44 && compactDigits.length === 44 && compactDigits.startsWith('2')) {
      accessKey44 = compactDigits;
    }
  }

  return { storeName, cnpj, issuedAt, accessKey44, declaredTotalCents };
}

function isItemHeaderLine(line: string): boolean {
  return (
    /^[A-Za-z0-9?\]!]{1,5}\s+[A-Za-z0-9]{4,15}\s+[A-Za-zÀ-ú]/.test(line) ||
    /^[0Oo][0Oo\d]{2}\s+[A-Za-zÀ-ú].{4,}$/.test(line)
  );
}

/**
 * Strategy 1: Standard Brazilian NFC-e 2-line item layout:
 * Line A: `001 7891991016230 CERV LT STELLA ARTOIS 350ML`
 * Line B: `1,000 CX x 35,92 F 35,92`
 */
export class BrazilianNfceTwoLineParser implements ReceiptParserStrategy {
  readonly name = 'BrazilianNfceTwoLineParser';

  parse(rawText: string): ParsedReceiptDraft | null {
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    const meta = extractStoreMetadata(lines);
    const items: ParsedReceiptItemDraft[] = [];
    const warnings: string[] = [];

    // Stop scanning items once footer starts
    const footerIndex = lines.findIndex((l) =>
      /QTD\.?\s*TOTAL|TOTAL DE ITENS|VALOR TOTAL|UALOR TOTAL|URLOR TOTAL|VALOR A PAGAR|UALOR A PAGAR|CHAVE DE ACESSO/i.test(
        l,
      ),
    );
    const bodyLines = footerIndex > 0 ? lines.slice(0, footerIndex) : lines;

    // Find header line if present
    const headerIndex = bodyLines.findIndex((l) =>
      /DESCRIC|CODIGO|VL-UNIT|VL-TOTAL|QTDE/i.test(l),
    );
    const startIdx = headerIndex >= 0 ? headerIndex + 1 : 0;

    for (let i = startIdx; i < bodyLines.length; i += 1) {
      const cleanLine = stripLeadingBorderNoise(bodyLines[i]);

      // Match item header line:
      // 1) 1-5 char index (or OCR-merged qty+index like 23000) + 4-15 char EAN/code + description
      // 2) Or clear 3-digit index (001..099, including O03) + description when barcode OCR failed
      const headerWithCode = cleanLine.match(
        /^([A-Za-z0-9?\]!]{1,5})\s+([A-Za-z0-9]{4,15})\s+([A-Za-zÀ-ú].{3,})$/,
      );
      const headerWithoutCode = !headerWithCode
        ? cleanLine.match(/^([0Oo][0Oo\d]{2})\s+([A-Za-zÀ-ú].{4,})$/)
        : null;

      // Exclude lines that are clearly quantity lines (start with 1,000 / 0,200 / UN / KG)
      const looksLikeQtyLine =
        /^\d{1,3}[.,]\d{3}\b/.test(cleanLine) ||
        /\b(UN|KG|CX|LT|PCT)\b\s*[xX*]/i.test(cleanLine);

      if ((!headerWithCode && !headerWithoutCode) || looksLikeQtyLine) {
        continue;
      }

      const rawIdx = normalizeOcrDigits((headerWithCode ?? headerWithoutCode)![1]).replace(
        /\D/g,
        '',
      );
      const lineNum = Number.parseInt(rawIdx || String(items.length + 1), 10);
      const code = headerWithCode
        ? normalizeOcrDigits(headerWithCode[2]).replace(/\D/g, '')
        : '';
      let rawDesc = headerWithCode ? headerWithCode[3] : headerWithoutCode![2];

      if (/CNPJ|OLIVENCA|TANCREDO|CUPOM|FISCAL/i.test(rawDesc)) {
        continue;
      }

      // Inspect next line for quantity, unit, unitPrice, totalPrice (unless next line is itself a new item!)
      const cleanNext = stripLeadingBorderNoise(bodyLines[i + 1] ?? '');
      const nextLooksLikeItem = isItemHeaderLine(cleanNext);
      const qtySource = nextLooksLikeItem ? '' : cleanNext;

      let quantity = 1;
      let unit = 'UN';
      let unitPriceCents = 0;
      let totalPriceCents = 0;

      const qtyMatch = qtySource.match(
        /^([A-Za-z0-9]{1,3}[.,][A-Za-z0-9]{3})["'`]?\s*([A-Za-z0-9]{1,4})\b/i,
      );
      if (qtyMatch) {
        const qNorm = normalizeOcrDigits(qtyMatch[1]).replace(',', '.');
        const qParsed = Number.parseFloat(qNorm);
        if (Number.isFinite(qParsed) && qParsed > 0 && qParsed < 500) {
          quantity = qParsed;
        }
        unit = ReceiptNormalizer.normalizeUnit(qtyMatch[2], rawDesc);
      }

      const pricesOnNext = extractMoneyCandidates(qtySource);
      if (pricesOnNext.length >= 2) {
        unitPriceCents = pricesOnNext[0].cents;
        totalPriceCents = pricesOnNext[pricesOnNext.length - 1].cents;
      } else if (pricesOnNext.length === 1) {
        const only = pricesOnNext[0].cents;
        if (Math.abs(quantity - 1) < 0.001) {
          unitPriceCents = only;
          totalPriceCents = only;
        } else if (
          /\bx\b/i.test(
            qtySource.split(pricesOnNext[0].formatEmvAmount().replace('.', ','))[0] ?? '',
          )
        ) {
          unitPriceCents = only;
        } else {
          totalPriceCents = only;
        }
      }

      // Check trailing price on the same line if OCR collapsed lines
      if (totalPriceCents === 0 && unitPriceCents === 0) {
        const sameLinePrices = extractMoneyCandidates(cleanLine);
        if (sameLinePrices.length > 0) {
          totalPriceCents = sameLinePrices[sameLinePrices.length - 1].cents;
          rawDesc = rawDesc
            .replace(/\s+(?:R\$\s*)?[0-9OoIl]{1,4}[.,][0-9OoIl]{2}\s*$/, '')
            .trim();
        }
      }

      const description = ReceiptNormalizer.normalizeDescription(rawDesc);
      if (!description) {
        continue;
      }

      const reconciled = ReceiptNormalizer.reconcileItemNumbers({
        quantity,
        unitPriceCents,
        totalPriceCents,
      });

      if (reconciled.totalPriceCents > 0 || qtyMatch || headerWithCode) {
        if (qtyMatch || (!nextLooksLikeItem && pricesOnNext.length > 0)) {
          i += 1; // Consume quantity line
        }
        items.push({
          lineNumber: items.length + 1 || lineNum,
          code,
          description,
          quantity: reconciled.quantity,
          unit,
          unitPriceCents: reconciled.unitPriceCents,
          totalPriceCents: reconciled.totalPriceCents,
          confidence:
            reconciled.totalPriceCents > 0 && !reconciled.needsReview ? 'high' : 'medium',
          needsReview: reconciled.needsReview,
        });
      }
    }

    if (items.length === 0) return null;

    const sumCents = items.reduce((acc, it) => acc + it.totalPriceCents, 0);
    if (meta.declaredTotalCents > 0 && Math.abs(meta.declaredTotalCents - sumCents) > 5) {
      warnings.push(
        `Soma extraída (${Money.fromCents(sumCents).formatBrl()}) difere do total impresso (${Money.fromCents(meta.declaredTotalCents).formatBrl()}). Confira os valores abaixo.`,
      );
    }

    return {
      ...meta,
      items,
      warnings,
      strategyUsed: this.name,
    };
  }
}

/**
 * Strategy 2: Fallback for single-line bar/restaurant receipts (`2x Cerveja 24,00`).
 */
export class SingleLineReceiptParser implements ReceiptParserStrategy {
  readonly name = 'SingleLineReceiptParser';

  parse(rawText: string): ParsedReceiptDraft | null {
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const meta = extractStoreMetadata(lines);
    const items: ParsedReceiptItemDraft[] = [];

    for (const line of lines) {
      if (/TOTAL|SUBTOTAL|TROCO|DINHEIRO|CARTAO|DEBITO|CREDITO|CNPJ|TRIBUTO/i.test(line)) {
        continue;
      }
      const match = line.match(
        /^(?:(\d+)\s*[xX*]\s*)?(.{4,}?)\s+(?:R\$\s*)?(\d{1,4}[.,]\d{2})$/,
      );
      if (!match) continue;
      const qty = match[1] ? Number.parseInt(match[1], 10) : 1;
      const price = parsePriceToken(match[3]);
      if (!price) continue;

      const description = ReceiptNormalizer.normalizeDescription(match[2]);
      if (!description) continue;

      const reconciled = ReceiptNormalizer.reconcileItemNumbers({
        quantity: qty > 0 ? qty : 1,
        unitPriceCents: 0,
        totalPriceCents: price.cents,
      });

      items.push({
        lineNumber: items.length + 1,
        code: '',
        description,
        quantity: reconciled.quantity,
        unit: ReceiptNormalizer.normalizeUnit('UN'),
        unitPriceCents: reconciled.unitPriceCents,
        totalPriceCents: reconciled.totalPriceCents,
        confidence: 'medium',
        needsReview: reconciled.needsReview,
      });
    }

    if (items.length === 0) return null;
    return {
      ...meta,
      items,
      warnings: ['Formato genérico detectado — confira as descrições e valores extraídos.'],
      strategyUsed: this.name,
    };
  }
}

/**
 * Strategy 0: Structured tabular receipt card format (`notas-extraidas/*.png`):
 * `# | NOME DO ITEM | QUANTIDADE | PREÇO UNIT. | PREÇO FINAL`
 * Example: `01 CERV LT STELLA ARTOIS 350ML 1,000 CX R$ 35,92 R$ 35,92`
 */
export class StructuredTableReceiptParser implements ReceiptParserStrategy {
  readonly name = 'StructuredTableReceiptParser';

  parse(rawText: string): ParsedReceiptDraft | null {
    const lines = rawText
      .split(/\r?\n/)
      .map(stripLeadingBorderNoise)
      .filter(Boolean);

    const meta = extractStoreMetadata(lines);
    const items: ParsedReceiptItemDraft[] = [];
    const warnings: string[] = [];

    const rowRegex =
      /^(\d{1,3})\s+(.+?)\s+([0-9OoIl]{1,3}[.,][0-9OoIl]{3})\s+([A-Za-z0-9]{1,4})\s+(?:R?\$?\s*)?([0-9OoIl]{1,5}[.,][0-9OoIl]{2})\s+(?:R?\$?\s*)?([0-9OoIl]{1,5}[.,][0-9OoIl]{2})$/;

    for (const line of lines) {
      const match = line.match(rowRegex);
      if (!match) continue;

      const lineNum = Number.parseInt(match[1], 10) || items.length + 1;
      const rawDesc = match[2];
      const description = ReceiptNormalizer.normalizeDescription(rawDesc);
      if (!description) continue;

      const qtyStr = normalizeOcrDigits(match[3]).replace(',', '.');
      const parsedQty = Number.parseFloat(qtyStr);
      const quantity = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;

      const unit = ReceiptNormalizer.normalizeUnit(match[4], rawDesc);
      const unitMoney = parsePriceToken(match[5]);
      const totalMoney = parsePriceToken(match[6]);

      const reconciled = ReceiptNormalizer.reconcileItemNumbers({
        quantity,
        unitPriceCents: unitMoney?.cents ?? 0,
        totalPriceCents: totalMoney?.cents ?? 0,
      });

      items.push({
        lineNumber: lineNum,
        code: '',
        description,
        quantity: reconciled.quantity,
        unit,
        unitPriceCents: reconciled.unitPriceCents,
        totalPriceCents: reconciled.totalPriceCents,
        confidence: reconciled.needsReview ? 'medium' : 'high',
        needsReview: reconciled.needsReview,
      });
    }

    if (items.length === 0) return null;

    const sumCents = items.reduce((acc, it) => acc + it.totalPriceCents, 0);
    if (meta.declaredTotalCents > 0 && Math.abs(meta.declaredTotalCents - sumCents) > 5) {
      warnings.push(
        `Soma extraída (${Money.fromCents(sumCents).formatBrl()}) difere do total impresso (${Money.fromCents(meta.declaredTotalCents).formatBrl()}). Confira os valores abaixo.`,
      );
    }

    return {
      ...meta,
      items,
      warnings,
      strategyUsed: this.name,
    };
  }
}

export class ReceiptParserEngine {
  private readonly strategies: ReceiptParserStrategy[];

  constructor(
    strategies: ReceiptParserStrategy[] = [
      new StructuredTableReceiptParser(),
      new BrazilianNfceTwoLineParser(),
      new SingleLineReceiptParser(),
    ],
  ) {
    this.strategies = strategies;
  }

  parse(rawText: string, qrAccessKey?: string): ParsedReceiptDraft {
    for (const strategy of this.strategies) {
      const result = strategy.parse(rawText);
      if (result && result.items.length > 0) {
        if (qrAccessKey && !result.accessKey44) {
          result.accessKey44 = qrAccessKey;
        }
        return result;
      }
    }

    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const meta = extractStoreMetadata(lines);
    return {
      ...meta,
      accessKey44: qrAccessKey ?? meta.accessKey44,
      items: [],
      warnings: [
        'Não foi possível identificar automaticamente os itens desta imagem. Adicione os itens manualmente ou tente uma foto mais nítida.',
      ],
      strategyUsed: 'EmptyFallback',
    };
  }
}
