export type NormalizedUnit = 'UN' | 'KG' | 'CX' | 'L' | 'PCT';

export interface ReconcileItemNumbersParams {
  quantity: number;
  unitPriceCents: number;
  totalPriceCents: number;
}

export interface ReconciledItemNumbers {
  quantity: number;
  unitPriceCents: number;
  totalPriceCents: number;
  needsReview: boolean;
}

const PORTUGUESE_CONNECTORS = new Set([
  'a',
  'com',
  'da',
  'das',
  'de',
  'do',
  'dos',
  'e',
  'em',
  'na',
  'nas',
  'no',
  'nos',
  'o',
  'para',
]);

const UPPERCASE_PACK_CODES = new Set(['CX', 'LN', 'PCT', 'TP', 'UN', 'VD']);

const UNIT_MAP: Record<string, NormalizedUnit> = {
  UN: 'UN',
  ON: 'UN',
  '0N': 'UN',
  DK: 'UN',
  DN: 'UN',
  NN: 'UN',
  UM: 'UN',
  UH: 'UN',
  VN: 'UN',
  U1: 'UN',
  UI: 'UN',
  U: 'UN',
  UNID: 'UN',
  UND: 'UN',
  UNI: 'UN',
  KG: 'KG',
  KA: 'KG',
  KO: 'KG',
  K6: 'KG',
  K9: 'KG',
  KC: 'KG',
  RG: 'KG',
  XG: 'KG',
  K: 'KG',
  KGS: 'KG',
  CX: 'CX',
  CK: 'CX',
  C8: 'CX',
  OX: 'CX',
  CXA: 'CX',
  CAIXA: 'CX',
  PCT: 'PCT',
  PC: 'PCT',
  PT: 'PCT',
  PGT: 'PCT',
  PKT: 'PCT',
  FD: 'PCT',
  PAC: 'PCT',
  L: 'L',
  LTS: 'L',
  LIT: 'L',
  LITRO: 'L',
  LITROS: 'L',
};

const DESCRIPTION_EXPANSIONS: ReadonlyArray<[RegExp, string]> = [
  [/\bCARNE\s+BOV(?:INA)?\b/gi, 'Carne Bovina'],
  [/\bPAO\s+ZINHO\b|\bPAOZINHO\b/gi, 'Pãozinho'],
  [/\bCERV(?:EJA)?\b|\bCERU\b/gi, 'Cerveja'],
  [/\bLT\b/gi, 'Lata'],
  [/\bREFRI?\b|\bREPL\b/gi, 'Refri'],
  [/\bLING(?:UICA|UIÇA)?\b/gi, 'Linguiça'],
  [/\bENERG(?:ETICO|ÉTICO)?\b/gi, 'Energético'],
  [/\bCOQ(?:UETEL)?\b/gi, 'Coquetel'],
  [/\bALC(?:OOLICO|OÓLICO)?\b/gi, 'Alcoólico'],
  [/\bLI[HM][AÃ]O\b/gi, 'Limão'],
  [/\bTHAI[TI]+\b/gi, 'Tahiti'],
  [/\bAMEND(?:OIM)?\b/gi, 'Amendoim'],
  [/\bMARAT[AÁ]\b/gi, 'Maratá'],
];

function capitalizeSegment(segment: string): string {
  if (!segment) return segment;
  return segment.charAt(0).toUpperCase() + segment.slice(1).toLowerCase();
}

function toTitleCasePortuguese(text: string): string {
  const words = text.split(/\s+/).filter(Boolean);
  return words
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (idx > 0 && PORTUGUESE_CONNECTORS.has(lower)) {
        return lower;
      }
      if (word.includes('-')) {
        return word
          .split('-')
          .map((part, pIdx) =>
            pIdx > 0 && PORTUGUESE_CONNECTORS.has(part.toLowerCase())
              ? part.toLowerCase()
              : capitalizeSegment(part),
          )
          .join('-');
      }
      return capitalizeSegment(word);
    })
    .join(' ');
}

function formatDescriptionToken(token: string, index: number): string {
  const lower = token.toLowerCase();

  if (index > 0 && PORTUGUESE_CONNECTORS.has(lower)) {
    return lower;
  }

  // Measurement tokens: 350ml, 2L, 800g, 2kg, 1un
  if (/^\d+(?:[.,]\d+)?(?:ml|kg|g|un)$/i.test(token)) {
    return lower;
  }
  if (/^\d+(?:[.,]\d+)?l$/i.test(token)) {
    return `${token.slice(0, -1)}L`;
  }
  if (/^(?:kg|g|ml)$/i.test(token)) {
    return lower;
  }
  if (/^l$/i.test(token)) {
    return 'L';
  }

  // Dimension expressions like 58X70X0 -> 58x70x0
  if (/^\d+(?:[xX]\d+)+$/.test(token)) {
    return lower;
  }

  // Known uppercase packaging codes
  const upper = token.toUpperCase();
  if (UPPERCASE_PACK_CODES.has(upper)) {
    return upper;
  }

  if (token.includes('-')) {
    return token
      .split('-')
      .map((part, pIdx) =>
        pIdx > 0 && PORTUGUESE_CONNECTORS.has(part.toLowerCase())
          ? part.toLowerCase()
          : capitalizeSegment(part),
      )
      .join('-');
  }

  return capitalizeSegment(token);
}

/**
 * Pure domain-adjacent normalizer for OCR-extracted receipt metadata, units, descriptions, and item math.
 */
export class ReceiptNormalizer {
  static normalizeStoreName(raw: string): string {
    const cleaned = raw
      .replace(/[|[\]{}~^_*]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[^A-Za-zÀ-ú0-9]+|[^A-Za-zÀ-ú0-9.)]+$/g, '')
      .trim();

    if (!cleaned || !/[A-Za-zÀ-ú]{2,}/.test(cleaned)) {
      return 'Nota Fiscal';
    }

    if (/ATAKAR[EF]J[O0D)\]]?/i.test(cleaned)) {
      return 'Atakarejo';
    }

    const hasLowercase = /[a-zà-ú]/.test(cleaned);
    const formatted = hasLowercase ? cleaned : toTitleCasePortuguese(cleaned);
    const bounded = formatted.slice(0, 48).trim();
    return bounded.length >= 2 ? bounded : 'Nota Fiscal';
  }

  static normalizeUnit(raw: string, context?: string): NormalizedUnit {
    const token = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!token) return 'UN';

    if (token === 'LT') {
      if (
        context &&
        /\b(LATA|LT|CERV|CERVEJA|REFR|REFRI|ENERG|\d+\s*ML)\b/i.test(context)
      ) {
        return 'UN';
      }
      return 'L';
    }

    return UNIT_MAP[token] ?? 'UN';
  }

  static normalizeDescription(raw: string): string {
    let text = raw
      .replace(/[|[\]{}~^_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[^A-Za-zÀ-ú0-9]+/, '')
      .trim();

    // Remove trailing OCR noise tokens (RR, RE, nl, Ha) and stray trailing punctuation
    let prev = '';
    while (text !== prev) {
      prev = text;
      text = text
        .replace(/(?:\s+(?:RR|RE|nl|Ha)|[\s.,;:\-*=]+)$/i, '')
        .trim();
    }

    if (!text) return '';

    for (const [pattern, replacement] of DESCRIPTION_EXPANSIONS) {
      text = text.replace(pattern, replacement);
    }

    return text
      .split(/\s+/)
      .filter(Boolean)
      .map((token, idx) => formatDescriptionToken(token, idx))
      .join(' ')
      .trim();
  }

  static reconcileItemNumbers(
    params: ReconcileItemNumbersParams,
  ): ReconciledItemNumbers {
    const hasValidQty = Number.isFinite(params.quantity) && params.quantity > 0;
    const quantity = hasValidQty ? Math.round(params.quantity * 1000) / 1000 : 1;

    let unitPriceCents =
      Number.isFinite(params.unitPriceCents) && params.unitPriceCents > 0
        ? Math.round(params.unitPriceCents)
        : 0;
    let totalPriceCents =
      Number.isFinite(params.totalPriceCents) && params.totalPriceCents > 0
        ? Math.round(params.totalPriceCents)
        : 0;

    if (totalPriceCents <= 0 && unitPriceCents > 0) {
      totalPriceCents = Math.round(quantity * unitPriceCents);
    } else if (unitPriceCents <= 0 && totalPriceCents > 0) {
      unitPriceCents = Math.round(totalPriceCents / quantity);
    }

    const expectedTotal = Math.round(quantity * unitPriceCents);
    const tolerance = Math.max(5, Math.round(totalPriceCents * 0.02));
    const isInconsistent =
      unitPriceCents > 0 &&
      totalPriceCents > 0 &&
      Math.abs(expectedTotal - totalPriceCents) > tolerance;

    const needsReview = !hasValidQty || totalPriceCents <= 0 || isInconsistent;

    return {
      quantity,
      unitPriceCents,
      totalPriceCents,
      needsReview,
    };
  }
}
