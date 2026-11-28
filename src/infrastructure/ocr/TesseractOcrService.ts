import { createWorker, type Worker } from 'tesseract.js';
import { Receipt } from '../../domain/receipt/Receipt';
import { ReceiptItem } from '../../domain/receipt/ReceiptItem';
import { Money } from '../../domain/shared/Money';
import { ImagePreprocessorPipeline } from './ImagePreprocessorPipeline';
import { ReceiptParserEngine, type ParsedReceiptDraft } from './NfceParserStrategy';
import { QrCodeReader } from './QrCodeReader';

export interface OcrProgressUpdate {
  stage: 'preprocessing' | 'qr' | 'ocr' | 'parsing';
  progress: number; // 0..1
  message: string;
}

export interface ReceiptScanResult {
  receipt: Receipt;
  draft: ParsedReceiptDraft;
}

/**
 * Facade & Singleton Worker Manager orchestrating Image Preprocessing + QR Scan + Tesseract OCR + Parser Engine.
 */
export class TesseractOcrService {
  private static workerPromise: Promise<Worker> | null = null;
  private static activeProgressHandler: ((p: number) => void) | null = null;
  private static readonly parserEngine = new ReceiptParserEngine();

  private static async getWorker(): Promise<Worker> {
    if (!this.workerPromise) {
      this.workerPromise = createWorker('eng', 1, {
        logger: (info) => {
          if (info.status === 'recognizing text' && typeof info.progress === 'number') {
            TesseractOcrService.activeProgressHandler?.(info.progress);
          }
        },
      }).then(async (worker) => {
        await worker.setParameters({
          tessedit_pageseg_mode: '6' as never,
        });
        return worker;
      });
    }
    return this.workerPromise;
  }

  static async scanReceiptImage(
    file: File | Blob,
    titleFallback: string,
    onUpdate?: (update: OcrProgressUpdate) => void,
  ): Promise<ReceiptScanResult> {
    onUpdate?.({
      stage: 'preprocessing',
      progress: 0.12,
      message: 'Recortando nota e ajustando contraste...',
    });

    const preprocessed = await ImagePreprocessorPipeline.process(file);

    onUpdate?.({
      stage: 'qr',
      progress: 0.25,
      message: 'Lendo QR Code da NFC-e...',
    });
    const qrMeta = QrCodeReader.scanCanvas(preprocessed.originalCanvas);

    onUpdate?.({
      stage: 'ocr',
      progress: 0.32,
      message: 'Reconhecendo itens e preços...',
    });

    const worker = await this.getWorker();
    TesseractOcrService.activeProgressHandler = (p) => {
      onUpdate?.({
        stage: 'ocr',
        progress: 0.32 + p * 0.58,
        message: `Lendo texto da nota (${Math.round(p * 100)}%)...`,
      });
    };

    let text = '';
    try {
      const result = await worker.recognize(preprocessed.ocrBlob);
      text = result.data.text;
    } finally {
      TesseractOcrService.activeProgressHandler = null;
    }

    onUpdate?.({
      stage: 'parsing',
      progress: 0.94,
      message: 'Estruturando itens da nota fiscal...',
    });

    const draft = this.parserEngine.parse(text, qrMeta.accessKey44);

    const receiptId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? `rec_${crypto.randomUUID().slice(0, 8)}`
        : `rec_${Date.now()}`;

    const items = draft.items.map(
      (it, idx) =>
        new ReceiptItem({
          id: `${receiptId}_item_${idx + 1}`,
          lineNumber: it.lineNumber,
          code: it.code,
          description: it.description,
          quantity: it.quantity,
          unit: it.unit,
          unitPrice: Money.fromCents(it.unitPriceCents),
          totalPrice: Money.fromCents(it.totalPriceCents),
          needsReview: it.needsReview,
        }),
    );

    const receipt = new Receipt({
      id: receiptId,
      title: draft.storeName !== 'Nota Fiscal' ? draft.storeName : titleFallback,
      storeName: draft.storeName !== 'Nota Fiscal' ? draft.storeName : titleFallback,
      cnpj: draft.cnpj,
      issuedAt: draft.issuedAt,
      accessKey44: draft.accessKey44,
      declaredTotal: Money.fromCents(draft.declaredTotalCents),
      rawOcrText: text,
      thumbnailDataUrl: preprocessed.thumbnailDataUrl,
      items,
    });

    onUpdate?.({
      stage: 'parsing',
      progress: 1,
      message: `${items.length} itens encontrados`,
    });

    return { receipt, draft };
  }
}
