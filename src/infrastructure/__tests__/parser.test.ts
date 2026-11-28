import LZString from 'lz-string';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Receipt } from '../../domain/receipt/Receipt';
import { ReceiptItem } from '../../domain/receipt/ReceiptItem';
import { ResenhaSession } from '../../domain/session/ResenhaSession';
import { Money } from '../../domain/shared/Money';
import {
  BrazilianNfceTwoLineParser,
  ReceiptParserEngine,
  SingleLineReceiptParser,
  type ReceiptParserStrategy,
} from '../ocr/NfceParserStrategy';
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
      description: 'CERVEJA LT STELLA ARTOIS 350ML',
      quantity: 1,
      unit: 'CX',
      unitPriceCents: 3592,
      totalPriceCents: 3592,
      confidence: 'high',
    });

    expect(result?.items[1]).toEqual({
      lineNumber: 2,
      code: '2000123456789',
      description: 'CEBOLA BRANCA KG',
      quantity: 0.2,
      unit: 'KG',
      unitPriceCents: 383,
      totalPriceCents: 77,
      confidence: 'high',
    });

    expect(result?.items[2]).toEqual({
      lineNumber: 3,
      code: '7891001234567',
      description: 'CARNE BOVINA PICANHA KG',
      quantity: 2.5,
      unit: 'KG',
      unitPriceCents: 2400,
      totalPriceCents: 6000,
      confidence: 'high',
    });

    expect(result?.items[3]).toEqual({
      lineNumber: 4,
      code: '7894900011517',
      description: 'REFRI COCA COLA 2L',
      quantity: 1,
      unit: 'UN',
      unitPriceCents: 271,
      totalPriceCents: 271,
      confidence: 'high',
    });
  });

  it('normalizes OCR unit typos (DK -> UN, CK -> CX) and LING abbreviation', () => {
    const ocr = `
MERCADO DO PORTO LTDA
001 7891111222233 LING TOSCANA PCT
1,000 DK x 18,50 18,50
002 7894444555566 CERV HEINEKEN LATAO
1,000 CK x 48,00 48,00
VALOR A PAGAR R$ 66,50
`;
    const result = parser.parse(ocr);

    expect(result).not.toBeNull();
    expect(result?.storeName).toBe('MERCADO DO PORTO LTDA');
    expect(result?.declaredTotalCents).toBe(6650);
    expect(result?.items[0].description).toBe('LINGUICA TOSCANA PCT');
    expect(result?.items[0].unit).toBe('UN');
    expect(result?.items[1].description).toBe('CERVEJA HEINEKEN LATAO');
    expect(result?.items[1].unit).toBe('CX');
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
      quantity: 3,
      unitPriceCents: 250,
      totalPriceCents: 750,
      confidence: 'high',
    });
    expect(result?.items[1]).toMatchObject({
      quantity: 2,
      unitPriceCents: 800,
      totalPriceCents: 1600,
      confidence: 'high',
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
    expect(result?.declaredTotalCents).toBe(3000);
    expect(result?.items).toHaveLength(1);
    expect(result?.items[0]).toMatchObject({
      description: 'GELO FILTRADO 5KG 15,00',
      unitPriceCents: 1500,
      totalPriceCents: 1500,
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

  it('parses single-line restaurant items with quantities, currency symbols, and skips summary lines', () => {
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
    expect(result?.storeName).toBe('BAR E PETISCARIA MARESIA');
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
    });
    expect(result?.items[1]).toMatchObject({
      lineNumber: 2,
      description: 'CERVEJA Garrafa 600ml',
      quantity: 3,
      unitPriceCents: 1500,
      totalPriceCents: 4500,
    });
    expect(result?.items[2]).toMatchObject({
      lineNumber: 3,
      description: 'Picanha na Chapa',
      quantity: 1,
      unitPriceCents: 8990,
      totalPriceCents: 8990,
    });
    expect(result?.items[3]).toMatchObject({
      lineNumber: 4,
      description: 'Batata Frita Grande',
      quantity: 1,
      unitPriceCents: 4200,
      totalPriceCents: 4200,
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
    expect(result.storeName).toBe('RESTAURANTE SABOR BAIANO');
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
            description: 'ITEM TESTE',
            quantity: 1,
            unit: 'UN',
            unitPriceCents: 1000,
            totalPriceCents: 1000,
            confidence: 'high',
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
          description: 'CERVEJA LT STELLA ARTOIS 350ML',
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
          description: 'CARNE BOVINA PICANHA KG',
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
    expect(decoded.id).toBe('resenha_test_1');
    expect(decoded.title).toBe('Churrasco da Praia');
    expect(decoded.mode).toBe('admin_assign');
    expect(decoded.activeParticipantId).toBe(maria.id);

    expect(decoded.participants.map((p) => ({ id: p.id, name: p.name }))).toEqual([
      { id: joao.id, name: 'Joao' },
      { id: maria.id, name: 'Maria' },
    ]);

    expect(decoded.receipts).toHaveLength(1);
    const decodedReceipt = decoded.receipts[0];
    expect(decodedReceipt.storeName).toBe('Atakarejo');
    expect(decodedReceipt.cnpj).toBe('73.849.952/0011-75');
    expect(decodedReceipt.issuedAt).toBe('28/11/2026');
    expect(decodedReceipt.accessKey44).toBe('29261173849952001175650010001234561000123456');
    expect(decodedReceipt.declaredTotal.cents).toBe(9940);
    expect(decodedReceipt.extraFee.cents).toBe(500);
    expect(decodedReceipt.discount.cents).toBe(200);
    expect(decodedReceipt.paidByParticipantId).toBe(joao.id);
    expect(decodedReceipt.thumbnailDataUrl).toBeUndefined();
    expect(decodedReceipt.rawOcrText).toBeUndefined();

    expect(decodedReceipt.items).toHaveLength(2);
    expect(decodedReceipt.items[1].getClaimWeight(joao.id)).toBe(2);
    expect(decodedReceipt.items[1].getClaimWeight(maria.id)).toBe(1);

    const originalReport = session.calculateSettlement();
    const decodedReport = decoded.calculateSettlement();
    expect(decodedReport.grandTotalAllReceipts.cents).toBe(
      originalReport.grandTotalAllReceipts.cents,
    );
    expect(decodedReport.transfers.map((t) => t.amount.cents)).toEqual(
      originalReport.transfers.map((t) => t.amount.cents),
    );

    // Also verify RSN1 access code & #resumo= URL view
    const accessCode = UrlShareCodec.encodeAccessCode(session);
    expect(accessCode.startsWith('RSN1-')).toBe(true);
    const fromCode = UrlShareCodec.decodeAccessCode(accessCode);
    expect(fromCode?.title).toBe('Churrasco da Praia');
    expect(fromCode?.receipts[0].items).toHaveLength(2);

    const summaryUrl = UrlShareCodec.encodeToUrl(session, 'summary');
    const summaryDecoded = UrlShareCodec.decodeFromHash(new URL(summaryUrl).hash);
    expect(summaryDecoded?.isSummaryView).toBe(true);
    expect(summaryDecoded?.session.title).toBe('Churrasco da Praia');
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
});
