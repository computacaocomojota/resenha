import LZString from 'lz-string';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Receipt } from '../../domain/receipt/Receipt';
import { ReceiptItem } from '../../domain/receipt/ReceiptItem';
import { ResenhaSession } from '../../domain/session/ResenhaSession';
import { Money } from '../../domain/shared/Money';
import { ImagePreprocessorPipeline } from '../ocr/ImagePreprocessorPipeline';
import {
  BrazilianNfceTwoLineParser,
  ReceiptParserEngine,
  SingleLineReceiptParser,
  StructuredTableReceiptParser,
  type ReceiptParserStrategy,
} from '../ocr/NfceParserStrategy';
import { ReceiptNormalizer } from '../ocr/ReceiptNormalizer';
import { UrlShareCodec } from '../persistence/SessionRepository';

const ATAKAREJO_NFCE_OCR = `
ATAKAREJO DISTRIBUIDOR DE ALIMENTOS LTDA
CNPJ: 73.849.952/0011-75
AV. TANCREDO NEVES, 1200 - ILHEUS BA
DOCUMENTO AUXILIAR DA NOTA FISCAL DE CONSUMIDOR ELETRONICA
28/11/2026 14:22:10
CODIGO DESCRICAO QTDE UN VL-UNIT VL-TOTAL
001 7891991016230 CERV LT STELLA ARTOIS 350ML
1,000 CX x 35,92 F T20,50% 35,92
002 2000123456789 CEBOLA BRANCA KG
0,200 KG x 3,83 I 0,77
OO3 7891OO1234567 CARNE BOV PICANHA KG
2,500 KA x 24,00 T20,50% 60,00
004 7894900011517 REFR COCA COLA 2L
1,000 ON x 2,71 T25,00% 2,71
QTD. TOTAL DE ITENS 4
VALOR TOTAL R$ 99,40
CHAVE DE ACESSO
2926 1173 8499 5200 1175 6500 1000 1234 5610 0012 3456
`;

describe('ReceiptNormalizer', () => {
  it('normalizes store names including Atakarejo OCR variants, artifacts, and Title Case', () => {
    expect(ReceiptNormalizer.normalizeStoreName('ATAKAREJO DIST DE ALIMENTOS SA')).toBe('Atakarejo');
    expect(ReceiptNormalizer.normalizeStoreName('ATAKAREJ0 DISTRIBUIDOR')).toBe('Atakarejo');
    expect(ReceiptNormalizer.normalizeStoreName('ATAKAREJD LTDA')).toBe('Atakarejo');
    expect(ReceiptNormalizer.normalizeStoreName('| MERCADO DO PORTO LTDA |')).toBe(
      'Mercado do Porto Ltda',
    );
    expect(ReceiptNormalizer.normalizeStoreName('BAR E PETISCARIA MARESIA')).toBe(
      'Bar e Petiscaria Maresia',
    );
    expect(ReceiptNormalizer.normalizeStoreName('Bar do Zé')).toBe('Bar do Zé');
    expect(ReceiptNormalizer.normalizeStoreName('123456')).toBe('Nota Fiscal');
  });

  it('maps OCR unit typos to canonical units and uses context for LT', () => {
    expect(ReceiptNormalizer.normalizeUnit('ON')).toBe('UN');
    expect(ReceiptNormalizer.normalizeUnit('0N')).toBe('UN');
    expect(ReceiptNormalizer.normalizeUnit('DK')).toBe('UN');
    expect(ReceiptNormalizer.normalizeUnit('DN')).toBe('UN');
    expect(ReceiptNormalizer.normalizeUnit('NN')).toBe('UN');

    expect(ReceiptNormalizer.normalizeUnit('KA')).toBe('KG');
    expect(ReceiptNormalizer.normalizeUnit('KO')).toBe('KG');
    expect(ReceiptNormalizer.normalizeUnit('K6')).toBe('KG');

    expect(ReceiptNormalizer.normalizeUnit('CK')).toBe('CX');
    expect(ReceiptNormalizer.normalizeUnit('C8')).toBe('CX');

    expect(ReceiptNormalizer.normalizeUnit('PCT')).toBe('PCT');
    expect(ReceiptNormalizer.normalizeUnit('FD')).toBe('PCT');

    expect(ReceiptNormalizer.normalizeUnit('L')).toBe('L');
    expect(ReceiptNormalizer.normalizeUnit('LT')).toBe('L');
    expect(ReceiptNormalizer.normalizeUnit('LT', 'CERV LT STELLA ARTOIS 350ML')).toBe('UN');
  });

  it('expands Brazilian receipt abbreviations, strips trailing OCR noise, and normalizes casing', () => {
    expect(ReceiptNormalizer.normalizeDescription('CERV LT STELLA ARTOIS 350ML nl |')).toBe(
      'Cerveja Lata Stella Artois 350ml',
    );
    expect(ReceiptNormalizer.normalizeDescription('CERU LT HEINEKEN Z ALC 350ML RR')).toBe(
      'Cerveja Lata Heineken Z Alcoólico 350ml',
    );
    expect(ReceiptNormalizer.normalizeDescription('REPL PET SPRITE 2L LIHAO Ha [')).toBe(
      'Refri Pet Sprite 2L Limão',
    );
    expect(ReceiptNormalizer.normalizeDescription('LIMAO THAITII kg RE')).toBe('Limão Tahiti kg');
    expect(ReceiptNormalizer.normalizeDescription('LING MISTA CONFIANCA kg')).toBe(
      'Linguiça Mista Confianca kg',
    );
    expect(ReceiptNormalizer.normalizeDescription('CARNE BOV PICANHA kg')).toBe(
      'Carne Bovina Picanha kg',
    );
    expect(ReceiptNormalizer.normalizeDescription('ENERG LT MONSTER 473ML MELANCIA')).toBe(
      'Energético Lata Monster 473ml Melancia',
    );
    expect(ReceiptNormalizer.normalizeDescription('COQ ALC DA ROCA BANAN 900ML')).toBe(
      'Coquetel Alcoólico da Roca Banan 900ml',
    );
    expect(ReceiptNormalizer.normalizeDescription('PAO ZINHO 300G BAG TRAD')).toBe(
      'Pãozinho 300g Bag Trad',
    );
    expect(ReceiptNormalizer.normalizeDescription('AMEND CROC YOKI SALG 800G')).toBe(
      'Amendoim Croc Yoki Salg 800g',
    );
    expect(ReceiptNormalizer.normalizeDescription('SUCO TP MARATA 1L MANGA')).toBe(
      'Suco TP Maratá 1L Manga',
    );
  });

  it('reconciles item numbers mathematically and flags needsReview on missing or inconsistent values', () => {
    expect(
      ReceiptNormalizer.reconcileItemNumbers({
        quantity: 1.044,
        unitPriceCents: 2209,
        totalPriceCents: 2306,
      }),
    ).toEqual({
      quantity: 1.044,
      unitPriceCents: 2209,
      totalPriceCents: 2306,
      needsReview: false,
    });

    expect(
      ReceiptNormalizer.reconcileItemNumbers({
        quantity: 3,
        unitPriceCents: 250,
        totalPriceCents: 0,
      }),
    ).toEqual({
      quantity: 3,
      unitPriceCents: 250,
      totalPriceCents: 750,
      needsReview: false,
    });

    expect(
      ReceiptNormalizer.reconcileItemNumbers({
        quantity: 2,
        unitPriceCents: 0,
        totalPriceCents: 1600,
      }),
    ).toEqual({
      quantity: 2,
      unitPriceCents: 800,
      totalPriceCents: 1600,
      needsReview: false,
    });

    expect(
      ReceiptNormalizer.reconcileItemNumbers({
        quantity: 1,
        unitPriceCents: 0,
        totalPriceCents: 0,
      }),
    ).toEqual({
      quantity: 1,
      unitPriceCents: 0,
      totalPriceCents: 0,
      needsReview: true,
    });

    expect(
      ReceiptNormalizer.reconcileItemNumbers({
        quantity: 2,
        unitPriceCents: 3592,
        totalPriceCents: 718,
      }),
    ).toEqual({
      quantity: 2,
      unitPriceCents: 3592,
      totalPriceCents: 718,
      needsReview: true,
    });
  });
});

describe('ImagePreprocessorPipeline.computePaperBoundingBox', () => {
  it('captures the full outer envelope of a tilted receipt without clipping right-edge prices', () => {
    const width = 400;
    const height = 400;
    const data = new Uint8ClampedArray(width * height * 4);

    // Fill background with dark warm tablecloth color
    for (let i = 0; i < data.length; i += 4) {
      data[i] = 90;
      data[i + 1] = 45;
      data[i + 2] = 40;
      data[i + 3] = 255;
    }

    // Draw a tilted neutral bright receipt: shifts from [70..230] at top to [140..330] at bottom
    for (let y = 20; y < 380; y += 1) {
      const progress = (y - 20) / 360;
      const left = Math.round(70 + progress * 70);
      const right = Math.round(230 + progress * 100);
      for (let x = left; x <= right; x += 1) {
        const idx = (y * width + x) * 4;
        data[idx] = 235;
        data[idx + 1] = 235;
        data[idx + 2] = 232;
      }
    }

    const box = ImagePreprocessorPipeline.computePaperBoundingBox(data, width, height);

    expect(box.x).toBeLessThanOrEqual(70);
    expect(box.x + box.width).toBeGreaterThanOrEqual(330);
    expect(box.y).toBeLessThanOrEqual(20);
    expect(box.y + box.height).toBeGreaterThanOrEqual(380);
  });
});

describe('BrazilianNfceTwoLineParser', () => {
  const parser = new BrazilianNfceTwoLineParser();

  it('parses realistic Atakarejo NFC-e OCR with noise, tax tokens, weighted items, and access key', () => {
    const result = parser.parse(ATAKAREJO_NFCE_OCR);

    expect(result).not.toBeNull();
    expect(result?.strategyUsed).toBe('BrazilianNfceTwoLineParser');
    expect(result?.storeName).toBe('Atakarejo');
    expect(result?.cnpj).toBe('73.849.952/0011-75');
    expect(result?.issuedAt).toBe('28/11/2026');
    expect(result?.accessKey44).toBe('29261173849952001175650010001234561000123456');
    expect(result?.declaredTotalCents).toBe(9940);
    expect(result?.warnings).toEqual([]);
    expect(result?.items).toHaveLength(4);

    expect(result?.items[0]).toEqual({
      lineNumber: 1,
      code: '7891991016230',
      description: 'Cerveja Lata Stella Artois 350ml',
      quantity: 1,
      unit: 'CX',
      unitPriceCents: 3592,
      totalPriceCents: 3592,
      confidence: 'high',
      needsReview: false,
    });

    expect(result?.items[1]).toEqual({
      lineNumber: 2,
      code: '2000123456789',
      description: 'Cebola Branca kg',
      quantity: 0.2,
      unit: 'KG',
      unitPriceCents: 383,
      totalPriceCents: 77,
      confidence: 'high',
      needsReview: false,
    });

    expect(result?.items[2]).toEqual({
      lineNumber: 3,
      code: '7891001234567',
      description: 'Carne Bovina Picanha kg',
      quantity: 2.5,
      unit: 'KG',
      unitPriceCents: 2400,
      totalPriceCents: 6000,
      confidence: 'high',
      needsReview: false,
    });

    expect(result?.items[3]).toEqual({
      lineNumber: 4,
      code: '7894900011517',
      description: 'Refri Coca Cola 2L',
      quantity: 1,
      unit: 'UN',
      unitPriceCents: 271,
      totalPriceCents: 271,
      confidence: 'high',
      needsReview: false,
    });
  });

  it('normalizes OCR unit typos (DK, 0N, K6, C8, DN, NN) and 5-digit product codes', () => {
    const ocr = `
MERCADO DO PORTO LTDA
001 7891111222233 LING TOSCANA PCT nl
1,000 DK x 18,50 18,50
002 7894444555566 CERU HEINEKEN LATAO RR
1,000 C8 x 48,00 48,00
003 72304 LING MISTA CONFIANCA kg
1,044 K6 x 22,09 T20,50% 23,06
004 95457 LIHAO THAITI kg [
0,200 KO x 3,83 I 0,77
005 7891095911837 AMEND CROC YOKI SALG 800G Ha
1,000 0N x 27,68 T20,50% 27,68
VALOR A PAGAR R$ 118,01
`;
    const result = parser.parse(ocr);

    expect(result).not.toBeNull();
    expect(result?.storeName).toBe('Mercado do Porto Ltda');
    expect(result?.declaredTotalCents).toBe(11801);
    expect(result?.items).toHaveLength(5);
    expect(result?.items[0]).toMatchObject({
      description: 'Linguiça Toscana PCT',
      unit: 'UN',
      needsReview: false,
    });
    expect(result?.items[1]).toMatchObject({
      description: 'Cerveja Heineken Latao',
      unit: 'CX',
      needsReview: false,
    });
    expect(result?.items[2]).toMatchObject({
      code: '72304',
      description: 'Linguiça Mista Confianca kg',
      quantity: 1.044,
      unit: 'KG',
      totalPriceCents: 2306,
      needsReview: false,
    });
    expect(result?.items[3]).toMatchObject({
      code: '95457',
      description: 'Limão Tahiti kg',
      quantity: 0.2,
      unit: 'KG',
      totalPriceCents: 77,
      needsReview: false,
    });
    expect(result?.items[4]).toMatchObject({
      description: 'Amendoim Croc Yoki Salg 800g',
      unit: 'UN',
      totalPriceCents: 2768,
      needsReview: false,
    });
  });

  it('handles single price on quantity line with and without multiplication marker', () => {
    const ocr = `
001 7890000111122 AGUA MINERAL 500ML
3,000 UN x 2,50
002 7890000333344 QUEIJO COALHO
2,000 UN 16,00
`;
    const result = parser.parse(ocr);

    expect(result?.items).toHaveLength(2);
    expect(result?.items[0]).toMatchObject({
      description: 'Agua Mineral 500ml',
      quantity: 3,
      unitPriceCents: 250,
      totalPriceCents: 750,
      confidence: 'high',
      needsReview: false,
    });
    expect(result?.items[1]).toMatchObject({
      description: 'Queijo Coalho',
      quantity: 2,
      unitPriceCents: 800,
      totalPriceCents: 1600,
      confidence: 'high',
      needsReview: false,
    });
  });

  it('flags needsReview when item price is missing or math is inconsistent', () => {
    const ocr = `
001 7891111111111 ENERGETICO SEM PRECO
002 7892222222222 CERV LT STELLA ARTOIS 350ML
2,000 CX x 35,92 F 7,18
`;
    const result = parser.parse(ocr);

    expect(result?.items).toHaveLength(2);
    expect(result?.items[0]).toMatchObject({
      totalPriceCents: 0,
      confidence: 'medium',
      needsReview: true,
    });
    expect(result?.items[1]).toMatchObject({
      quantity: 2,
      unitPriceCents: 3592,
      totalPriceCents: 718,
      confidence: 'medium',
      needsReview: true,
    });
  });

  it('recovers trailing price on item header line when OCR collapses lines and warns on total discrepancy', () => {
    const ocr = `
SUPERMERCADO CENTRAL
001 7891234567890 GELO FILTRADO 5KG 15,00
UALOR TOTAL R$ 30,00
`;
    const result = parser.parse(ocr);

    expect(result).not.toBeNull();
    expect(result?.storeName).toBe('Supermercado Central');
    expect(result?.declaredTotalCents).toBe(3000);
    expect(result?.items).toHaveLength(1);
    expect(result?.items[0]).toMatchObject({
      description: 'Gelo Filtrado 5kg',
      unitPriceCents: 1500,
      totalPriceCents: 1500,
      needsReview: false,
    });
    expect(result?.warnings).toHaveLength(1);
    expect(result?.warnings[0]).toContain('Soma extraída');
  });

  it('ignores non-item lines matching address/fiscal keywords and returns null when no items match', () => {
    const ocr = `
AV. TANCREDO NEVES
001 12345678 CUPOM FISCAL ELETRONICO
002 87654321 OLIVENCA ILHEUS
VALOR TOTAL R$ 0,00
`;
    expect(parser.parse(ocr)).toBeNull();
  });
});

describe('SingleLineReceiptParser', () => {
  const parser = new SingleLineReceiptParser();

  it('parses single-line restaurant items with normalized descriptions and skips summary lines', () => {
    const ocr = `
BAR E PETISCARIA MARESIA
CNPJ: 12.345.678/0001-99
Data: 28/11/2026
2 x Chopp Artesanal 28,00
3* CERV Garrafa 600ml R$ 45,00
Picanha na Chapa 89.90
Batata Frita Grande 42,00
SUBTOTAL 204,90
CARTAO CREDITO 204,90
VALOR TOTAL R$ 204,90
`;
    const result = parser.parse(ocr);

    expect(result).not.toBeNull();
    expect(result?.strategyUsed).toBe('SingleLineReceiptParser');
    expect(result?.storeName).toBe('Bar e Petiscaria Maresia');
    expect(result?.cnpj).toBe('12.345.678/0001-99');
    expect(result?.issuedAt).toBe('28/11/2026');
    expect(result?.declaredTotalCents).toBe(20490);
    expect(result?.warnings).toEqual([
      'Formato genérico detectado — confira as descrições e valores extraídos.',
    ]);
    expect(result?.items).toHaveLength(4);

    expect(result?.items[0]).toMatchObject({
      lineNumber: 1,
      description: 'Chopp Artesanal',
      quantity: 2,
      unit: 'UN',
      unitPriceCents: 1400,
      totalPriceCents: 2800,
      confidence: 'medium',
      needsReview: false,
    });
    expect(result?.items[1]).toMatchObject({
      lineNumber: 2,
      description: 'Cerveja Garrafa 600ml',
      quantity: 3,
      unitPriceCents: 1500,
      totalPriceCents: 4500,
      needsReview: false,
    });
    expect(result?.items[2]).toMatchObject({
      lineNumber: 3,
      description: 'Picanha na Chapa',
      quantity: 1,
      unitPriceCents: 8990,
      totalPriceCents: 8990,
      needsReview: false,
    });
    expect(result?.items[3]).toMatchObject({
      lineNumber: 4,
      description: 'Batata Frita Grande',
      quantity: 1,
      unitPriceCents: 4200,
      totalPriceCents: 4200,
      needsReview: false,
    });
  });

  it('returns null when no lines match single-line item pattern', () => {
    const result = parser.parse('TOTAL R$ 50,00\nDINHEIRO 50,00');
    expect(result).toBeNull();
  });
});

describe('ReceiptParserEngine', () => {
  const engine = new ReceiptParserEngine();

  it('uses BrazilianNfceTwoLineParser first and fills missing accessKey44 from QR parameter', () => {
    const ocrWithoutKey = ATAKAREJO_NFCE_OCR.replace(
      /CHAVE DE ACESSO[\s\S]*/,
      '',
    );
    const qrKey = '29261173849952001175650010009999991000999999';

    const result = engine.parse(ocrWithoutKey, qrKey);

    expect(result.strategyUsed).toBe('BrazilianNfceTwoLineParser');
    expect(result.accessKey44).toBe(qrKey);
    expect(result.items).toHaveLength(4);
  });

  it('keeps OCR-extracted accessKey44 instead of overwriting with qrAccessKey', () => {
    const qrKey = '29260000000000000000000000000000000000000000';
    const result = engine.parse(ATAKAREJO_NFCE_OCR, qrKey);

    expect(result.strategyUsed).toBe('BrazilianNfceTwoLineParser');
    expect(result.accessKey44).toBe('29261173849952001175650010001234561000123456');
  });

  it('falls back to SingleLineReceiptParser for single-line restaurant receipts', () => {
    const restaurantReceipt = `
RESTAURANTE SABOR BAIANO
CNPJ: 45.678.901/0001-23
2 x Moqueca de Peixe 130,00
Refrigerante Lata 8,50
Batata Frita 32,00
TOTAL R$ 170,50
`;
    const result = engine.parse(restaurantReceipt);

    expect(result.strategyUsed).toBe('SingleLineReceiptParser');
    expect(result.storeName).toBe('Restaurante Sabor Baiano');
    expect(result.items).toHaveLength(3);
    expect(result.items.map((i) => i.description)).toEqual([
      'Moqueca de Peixe',
      'Refrigerante Lata',
      'Batata Frita',
    ]);
    expect(result.items[0].quantity).toBe(2);
    expect(result.items[0].totalPriceCents).toBe(13000);
  });

  it('returns EmptyFallback with metadata, qrAccessKey, and guidance warning when no strategy succeeds', () => {
    const unparseable = `
ATAKAREJO
CNPJ: 73.849.952/0011-75
VALOR TOTAL R$ 45,00
IMAGEM BORRADA SEM ITENS LEGIVEIS
`;
    const qrKey = '29261173849952001175650010001234561000123456';
    const result = engine.parse(unparseable, qrKey);

    expect(result.strategyUsed).toBe('EmptyFallback');
    expect(result.storeName).toBe('Atakarejo');
    expect(result.declaredTotalCents).toBe(4500);
    expect(result.accessKey44).toBe(qrKey);
    expect(result.items).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('Não foi possível identificar automaticamente');
  });

  it('supports custom strategies via constructor injection', () => {
    const customStrategy: ReceiptParserStrategy = {
      name: 'CustomMockStrategy',
      parse: () => ({
        storeName: 'Custom Store',
        declaredTotalCents: 1000,
        items: [
          {
            lineNumber: 1,
            code: '1',
            description: 'Item Teste',
            quantity: 1,
            unit: 'UN',
            unitPriceCents: 1000,
            totalPriceCents: 1000,
            confidence: 'high',
            needsReview: false,
          },
        ],
        warnings: [],
        strategyUsed: 'CustomMockStrategy',
      }),
    };

    const customEngine = new ReceiptParserEngine([customStrategy]);
    const result = customEngine.parse('anything');
    expect(result.strategyUsed).toBe('CustomMockStrategy');
    expect(result.items).toHaveLength(1);
  });

  it('parses the structured notas-extraidas table format accurately with zero discrepancy', () => {
    const tableOcr = `
NOTA 2 - IMG_9948.JPG VALOR TOTAL
Atakarejo Dist. de Alimentos e Bebidas SA R$ 73,79
Olivenca, Ilhéus - BA - 27/11/2026 15:25:17 - Cupom 00075137 - N° 38339
# NOME DO ITEM QUANTIDADE PREGO UNIT. PREGO FINAL
01 CERV LT HEINEKEN Z ALC 350ML 4,000 UN R$ 4,95 R$ 19,80
02 COQ DAROCHA CAN GEN 900ML 1,000 UN R$ 17,19 R$ 17,19
03 ENERG BALY 2L TRAD 1,000 UN R$ 12,59 R$ 12,59
04 ENERG LT MONSTER 473ML MELANCIA 1,000 UN R$ 9,89 R$ 9,89
05 COPO NADIR DOSE OLE 1U60ML 2,000 UN R$ 5,09 R$ 10,18
06 SNICKERS 40G DARK 1,000 UN R$ 2,98 R$ 2,98
07 SACOLA CAMISETA BRANCA 58X70X0 036 4,000 UN R$ 0,29 R$ 1,16
7 itens - Cartao de débito Total conferido: R$ 73,79
`;

    const engine = new ReceiptParserEngine();
    const result = engine.parse(tableOcr);

    expect(result.strategyUsed).toBe('StructuredTableReceiptParser');
    expect(result.storeName).toBe('Atakarejo');
    expect(result.issuedAt).toBe('27/11/2026');
    expect(result.declaredTotalCents).toBe(7379);
    expect(result.warnings).toEqual([]);
    expect(result.items).toHaveLength(7);
    expect(result.items[0]).toMatchObject({
      lineNumber: 1,
      description: 'Cerveja Lata Heineken Z Alcoólico 350ml',
      quantity: 4,
      unit: 'UN',
      unitPriceCents: 495,
      totalPriceCents: 1980,
      needsReview: false,
    });
    expect(result.items[6]).toMatchObject({
      lineNumber: 7,
      quantity: 4,
      unit: 'UN',
      unitPriceCents: 29,
      totalPriceCents: 116,
      needsReview: false,
    });

    // Also test direct StructuredTableReceiptParser on Nota 3
    const direct = new StructuredTableReceiptParser().parse(`
NOTA 3 - IMG_9949.JPG VALOR TOTAL
Atakarejo Dist. de Alimentos e Bebidas SA R$ 99,40
01 CERV LT STELLA ARTOIS 350ML 2,000 CX R$ 35,92 R$ 71,84
02 CERV LT HEINEKEN Z ALC 350ML 2,000 UN R$ 4,95 R$ 9,90
03 COQ ALC DA ROCA BANAN 900ML 1,000 UN R$ 16,89 R$ 16,89
04 LIMAO THAITI kg 0,200 KG R$ 3,83 R$ 0,77
`);
    expect(direct?.items).toHaveLength(4);
    expect(direct?.declaredTotalCents).toBe(9940);
    expect(direct?.items[3].quantity).toBe(0.2);
    expect(direct?.items[3].unit).toBe('KG');
    expect(direct?.items[3].totalPriceCents).toBe(77);
  });
});

describe('UrlShareCodec', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('performs full lossless roundtrip for ResenhaSession while stripping heavy OCR/image fields', () => {
    vi.stubGlobal('window', {
      location: { href: 'https://resenha.app/app?tab=checkout' },
    });

    const session = new ResenhaSession({
      id: 'resenha_test_1',
      title: 'Churrasco da Praia',
      mode: 'admin_assign',
    });
    const joao = session.addParticipant('Joao');
    const maria = session.addParticipant('Maria');
    session.setActiveParticipant(maria.id);

    const receipt = new Receipt({
      id: 'rec_atakarejo',
      title: 'Atakarejo',
      storeName: 'Atakarejo',
      cnpj: '73.849.952/0011-75',
      issuedAt: '28/11/2026',
      accessKey44: '29261173849952001175650010001234561000123456',
      declaredTotal: Money.fromReais(99.4),
      extraFee: Money.fromReais(5),
      discount: Money.fromReais(2),
      paidByParticipantId: joao.id,
      rawOcrText: 'RAW OCR TEXT THAT SHOULD BE STRIPPED',
      thumbnailDataUrl: 'data:image/jpeg;base64,/9j/HEAVY_THUMBNAIL',
      items: [
        new ReceiptItem({
          id: 'item_1',
          lineNumber: 1,
          code: '7891991016230',
          description: 'Cerveja Lata Stella Artois 350ml',
          quantity: 1,
          unit: 'CX',
          unitPrice: Money.fromCents(3592),
          totalPrice: Money.fromCents(3592),
          claims: { [joao.id]: 1, [maria.id]: 1 },
        }),
        new ReceiptItem({
          id: 'item_2',
          lineNumber: 2,
          code: '7891001234567',
          description: 'Carne Bovina Picanha kg',
          quantity: 2.5,
          unit: 'KG',
          unitPrice: Money.fromCents(2400),
          totalPrice: Money.fromCents(6000),
          claims: { [joao.id]: 2, [maria.id]: 1 },
        }),
      ],
    });
    session.addReceipt(receipt);
    session.addPixReceiver({
      name: 'Joao',
      pixKeyRaw: 'joao@resenha.com.br',
      city: 'Ilheus',
      linkedParticipantId: joao.id,
    });

    const encodedUrl = UrlShareCodec.encodeToUrl(session);
    const parsedUrl = new URL(encodedUrl);
    expect(parsedUrl.origin).toBe('https://resenha.app');
    expect(parsedUrl.pathname).toBe('/app');
    expect(parsedUrl.hash.startsWith('#s=')).toBe(true);

    const decodedResult = UrlShareCodec.decodeFromHash(parsedUrl.hash);
    expect(decodedResult).not.toBeNull();
    expect(decodedResult?.isSummaryView).toBe(false);
    const decoded = decodedResult!.session;
    expect(decoded.title).toBe('Churrasco da Praia');
    expect(decoded.mode).toBe('admin_assign');

    expect(decoded.participants.map((p) => p.name)).toEqual(['Joao', 'Maria']);
    const [decodedJoao, decodedMaria] = decoded.participants;

    expect(decoded.receipts).toHaveLength(1);
    const decodedReceipt = decoded.receipts[0];
    expect(decodedReceipt.storeName).toBe('Atakarejo');
    expect(decodedReceipt.extraFee.cents).toBe(500);
    expect(decodedReceipt.discount.cents).toBe(200);
    expect(decodedReceipt.paidByParticipantId).toBe(decodedJoao.id);
    expect(decodedReceipt.thumbnailDataUrl).toBeUndefined();
    expect(decodedReceipt.rawOcrText).toBeUndefined();

    expect(decodedReceipt.items).toHaveLength(2);
    expect(decodedReceipt.items[1].getClaimWeight(decodedJoao.id)).toBe(2);
    expect(decodedReceipt.items[1].getClaimWeight(decodedMaria.id)).toBe(1);

    const originalReport = session.calculateSettlement();
    const decodedReport = decoded.calculateSettlement();
    expect(decodedReport.grandTotalAllReceipts.cents).toBe(
      originalReport.grandTotalAllReceipts.cents,
    );
    expect(decodedReport.transfers.map((t) => t.amount.cents)).toEqual(
      originalReport.transfers.map((t) => t.amount.cents),
    );

    // Verify ultra-compact RSN3 access code & #r= summary URL view
    const accessCode = UrlShareCodec.encodeAccessCode(session);
    expect(accessCode.startsWith('RSN3-')).toBe(true);
    const legacyLength = `RSN1-${LZString.compressToEncodedURIComponent(JSON.stringify(session.toSnapshot()))}`.length;
    expect(accessCode.length).toBeLessThan(legacyLength);

    const fromCode = UrlShareCodec.decodeAccessCode(accessCode);
    expect(fromCode?.title).toBe('Churrasco da Praia');
    expect(fromCode?.receipts[0].items).toHaveLength(2);

    const summaryUrl = UrlShareCodec.encodeToUrl(session, 'summary');
    const summaryParsed = new URL(summaryUrl);
    expect(summaryParsed.search).toBe('');
    expect(summaryUrl).toContain('#r=');
    const summaryDecoded = UrlShareCodec.decodeFromHash(summaryParsed.hash);
    expect(summaryDecoded?.isSummaryView).toBe(true);
    expect(summaryDecoded?.session.title).toBe('Churrasco da Praia');
  });

  it('creates and resolves ultra-short #k= links and RES- codes when /api/s KV endpoint is available', async () => {
    const session = new ResenhaSession({ title: 'Churrasco KV' });
    const joao = session.addParticipant('Joao');
    session.addReceipt(
      new Receipt({
        id: 'r1',
        title: 'Atakarejo',
        paidByParticipantId: joao.id,
        items: [
          new ReceiptItem({
            id: 'i1',
            lineNumber: 1,
            description: 'Cerveja Lata Stella Artois 350ml',
            totalPrice: Money.fromReais(71.84),
            claims: { [joao.id]: 1 },
          }),
        ],
      }),
    );

    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      location: { href: 'https://resenha-9nc.pages.dev/?foo=1' },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string, init?: RequestInit) => {
        if (input === '/api/s' && init?.method === 'POST') {
          const parsed = JSON.parse(String(init.body)) as { payload: string; view: string };
          store.set('a7K9mP', JSON.stringify(parsed));
          return new Response(JSON.stringify({ ok: true, id: 'a7K9mP' }), { status: 200 });
        }
        if (input.startsWith('/api/s?id=')) {
          const id = new URL(`https://x.test${input}`).searchParams.get('id') ?? '';
          const val = store.get(id);
          if (!val) return new Response('Not found', { status: 404 });
          const parsed = JSON.parse(val) as { payload: string; view: string };
          return new Response(JSON.stringify({ ok: true, ...parsed }), { status: 200 });
        }
        return new Response('Error', { status: 500 });
      }),
    );

    const short = await UrlShareCodec.createShortShareLink(session, 'summary');
    expect(short.isShortened).toBe(true);
    expect(short.url).toBe('https://resenha-9nc.pages.dev/#k=a7K9mP');
    expect(short.accessCode).toBe('RES-a7K9mP');

    const resolvedFromHash = await UrlShareCodec.resolveHashAsync('#k=a7K9mP');
    expect(resolvedFromHash?.isSummaryView).toBe(true);
    expect(resolvedFromHash?.session.title).toBe('Churrasco KV');

    const resolvedFromCode = await UrlShareCodec.resolveAccessCodeAsync('RES-a7K9mP');
    expect(resolvedFromCode?.title).toBe('Churrasco KV');
  });

  it('returns null for missing, malformed, non-JSON, or unsupported-version hashes', () => {
    expect(UrlShareCodec.decodeFromHash('')).toBeNull();
    expect(UrlShareCodec.decodeFromHash('#other=123')).toBeNull();
    expect(UrlShareCodec.decodeFromHash('#s=%%%invalid%%%')).toBeNull();

    const notJson = `#s=${LZString.compressToEncodedURIComponent('not-json')}`;
    expect(UrlShareCodec.decodeFromHash(notJson)).toBeNull();

    const wrongVersion = `#s=${LZString.compressToEncodedURIComponent(JSON.stringify({ version: 2 }))}`;
    expect(UrlShareCodec.decodeFromHash(wrongVersion)).toBeNull();
  });

  it('formats WhatsApp summary including transfers and unassigned remainder warning', () => {
    const session = new ResenhaSession({ title: 'Resenha Sexta' });
    const ana = session.addParticipant('Ana');
    const beto = session.addParticipant('Beto');

    session.addReceipt(
      new Receipt({
        id: 'r1',
        title: 'Mercado',
        paidByParticipantId: ana.id,
        items: [
          new ReceiptItem({
            id: 'i1',
            lineNumber: 1,
            description: 'Cerveja',
            totalPrice: Money.fromReais(40),
            claims: { [ana.id]: 1, [beto.id]: 1 },
          }),
          new ReceiptItem({
            id: 'i2',
            lineNumber: 2,
            description: 'Carvao',
            totalPrice: Money.fromReais(15),
          }),
        ],
      }),
    );
    session.addPixReceiver({
      name: 'Ana',
      pixKeyRaw: 'ana@pix.com',
      linkedParticipantId: ana.id,
    });

    const report = session.calculateSettlement();
    const summary = UrlShareCodec.formatWhatsAppSummary(session, report);

    expect(summary).toContain('*Resenha Sexta*');
    expect(summary).toContain(report.grandTotalAllReceipts.formatBrl());
    expect(summary).toContain('Ana:');
    expect(summary).toContain('Beto:');
    expect(summary).toContain('Acerto via Pix');
    expect(summary).toContain('Beto → Ana');
    expect(summary).toContain('ana@pix.com');
    expect(summary).toContain('itens sem divisão');
    expect(summary).toContain(Money.fromReais(15).formatBrl());
  });

  it('preserves isCommon flag through compact RSN3 share encoding and decoding', () => {
    const session = new ResenhaSession({ title: 'Churrasco RSN3', mode: 'self_select' });
    const ana = session.addParticipant('Ana');
    const beto = session.addParticipant('Beto');

    session.addReceipt(
      new Receipt({
        id: 'r1',
        title: 'Mercado',
        paidByParticipantId: ana.id,
        items: [
          new ReceiptItem({
            id: 'i1',
            lineNumber: 1,
            description: 'Carvao',
            totalPrice: Money.fromReais(20),
            isCommon: true,
            claims: { [ana.id]: 1, [beto.id]: 1 },
          }),
          new ReceiptItem({
            id: 'i2',
            lineNumber: 2,
            description: 'Heineken',
            totalPrice: Money.fromReais(30),
          }),
        ],
      }),
    );

    vi.stubGlobal('window', {
      location: { href: 'https://resenha-9nc.pages.dev/' },
    });
    const shareUrl = UrlShareCodec.encodeToUrl(session, 'edit');
    const parsedUrl = new URL(shareUrl);
    expect(parsedUrl.hash.startsWith('#s=')).toBe(true);
    const decoded = UrlShareCodec.decodeFromHash(parsedUrl.hash);

    expect(decoded).not.toBeNull();
    const decodedAna = decoded!.session.participants[0];
    const decodedBeto = decoded!.session.participants[1];
    expect(decoded?.isSummaryView).toBe(false);
    expect(decoded?.session.mode).toBe('self_select');
    expect(decoded?.session.receipts[0].items[0].isCommon).toBe(true);
    expect(decoded?.session.receipts[0].items[0].isClaimedBy(decodedAna.id)).toBe(true);
    expect(decoded?.session.receipts[0].items[0].isClaimedBy(decodedBeto.id)).toBe(true);
    expect(decoded?.session.receipts[0].items[1].isCommon).toBe(false);
  });
});
