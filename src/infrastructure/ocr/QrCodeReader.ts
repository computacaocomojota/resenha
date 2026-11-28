import jsQR from 'jsqr';

export interface ReceiptQrMetadata {
  rawUrl?: string;
  accessKey44?: string;
}

function extractAccessKeyFromUrl(urlText: string): string | undefined {
  const match = urlText.match(/(\d{44})/);
  return match?.[1];
}

/**
 * Scans multiple candidate sub-regions (especially lower half of receipt) using jsQR
 * so small NFC-e QR codes on high-res smartphone photos are detected reliably.
 */
export class QrCodeReader {
  static scanCanvas(canvas: HTMLCanvasElement): ReceiptQrMetadata {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return {};

    const w = canvas.width;
    const h = canvas.height;

    const regions = [
      // Bottom-left quadrant (where Brazilian NFC-e QR codes sit)
      { x: 0, y: Math.floor(h * 0.48), width: Math.floor(w * 0.65), height: Math.floor(h * 0.45) },
      // Bottom half full width
      { x: 0, y: Math.floor(h * 0.45), width: w, height: Math.floor(h * 0.55) },
      // Full image fallback
      { x: 0, y: 0, width: w, height: h },
    ];

    for (const region of regions) {
      if (region.width <= 0 || region.height <= 0) continue;
      const imageData = ctx.getImageData(region.x, region.y, region.width, region.height);
      const decoded = jsQR(imageData.data, region.width, region.height, {
        inversionAttempts: 'attemptBoth',
      });
      if (decoded?.data) {
        return {
          rawUrl: decoded.data,
          accessKey44: extractAccessKeyFromUrl(decoded.data),
        };
      }
    }

    return {};
  }
}
