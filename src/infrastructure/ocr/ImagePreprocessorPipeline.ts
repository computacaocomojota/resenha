export interface PreprocessedImageResult {
  ocrBlob: Blob;
  thumbnailDataUrl: string;
  originalCanvas: HTMLCanvasElement;
  cropBox: { x: number; y: number; width: number; height: number };
}

export interface CropBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ContiguousSpan {
  startPx: number;
  endPx: number;
  maxVal: number;
}

function loadImageElement(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

function longestContiguousSpan(
  samples: number[],
  step: number,
  thresholdRatio: number,
): ContiguousSpan {
  const maxVal = Math.max(...samples, 0);
  if (maxVal <= 0) {
    return { startPx: 0, endPx: 0, maxVal: 0 };
  }

  const threshold = maxVal * thresholdRatio;
  let bestStart = 0;
  let bestEnd = 0;
  let curStart: number | null = null;

  for (let i = 0; i < samples.length; i += 1) {
    if (samples[i] >= threshold) {
      if (curStart === null) curStart = i;
    } else if (curStart !== null) {
      if (i - curStart > bestEnd - bestStart) {
        bestStart = curStart;
        bestEnd = i;
      }
      curStart = null;
    }
  }
  if (curStart !== null && samples.length - curStart > bestEnd - bestStart) {
    bestStart = curStart;
    bestEnd = samples.length;
  }

  return {
    startPx: bestStart * step,
    endPx: bestEnd * step,
    maxVal,
  };
}

function isNeutralPaperPixel(
  data: Uint8ClampedArray,
  width: number,
  x: number,
  y: number,
  neighborOffset: number,
): boolean {
  const idx = (y * width + x) * 4;
  const r = data[idx];
  const g = data[idx + 1];
  const b = data[idx + 2];
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);

  if (r <= 135 || g <= 135 || b <= 135 || maxC - minC >= 28) {
    return false;
  }

  if (neighborOffset <= 0) return true;

  const idxL = (y * width + (x - neighborOffset)) * 4;
  const idxR = (y * width + (x + neighborOffset)) * 4;
  const warmL = Math.abs(data[idxL] - data[idxL + 2]);
  const warmR = Math.abs(data[idxR] - data[idxR + 2]);
  return warmL < 32 && warmR < 32;
}

/**
 * Pipeline Pattern preprocessing receipt photos in HTML5 Canvas:
 * 1. Resize to optimal OCR width (~1600px) preserving aspect ratio.
 * 2. Horizontal band-scanning paper detection to build a generous outer envelope that never clips tilted edges.
 * 3. Colored background suppression + gentle grayscale percentile contrast normalization.
 */
export class ImagePreprocessorPipeline {
  static computePaperBoundingBox(
    data: Uint8ClampedArray,
    width: number,
    height: number,
  ): CropBox {
    const step = Math.max(1, Math.min(4, Math.floor(Math.min(width, height) / 16)));
    const margin = Math.min(16, Math.floor(Math.min(width, height) / 8));
    const neighborOffset = Math.min(16, margin);
    const usableHeight = Math.max(1, height - margin * 2);
    const bandCount = Math.max(1, Math.min(10, Math.floor(usableHeight / step)));

    const colBinCount = Math.ceil(width / step);
    const rowSamples = new Array<number>(Math.ceil(height / step)).fill(0);

    let minLeft = width;
    let maxRight = 0;
    let foundBand = false;

    for (let b = 0; b < bandCount; b += 1) {
      const bandYStart = margin + Math.floor((b * usableHeight) / bandCount);
      const bandYEnd = margin + Math.floor(((b + 1) * usableHeight) / bandCount);
      const bandColSamples = new Array<number>(colBinCount).fill(0);
      let rowsInBand = 0;

      for (let y = bandYStart; y < bandYEnd; y += step) {
        rowsInBand += 1;
        const rowBin = Math.floor(y / step);
        for (let x = margin; x < width - margin; x += step) {
          if (isNeutralPaperPixel(data, width, x, y, neighborOffset)) {
            bandColSamples[Math.floor(x / step)] += 1;
            rowSamples[rowBin] += 1;
          }
        }
      }

      const span = longestContiguousSpan(bandColSamples, step, 0.35);
      const minBandPeak = Math.max(2, Math.floor(rowsInBand * 0.25));
      if (span.maxVal >= minBandPeak && span.endPx - span.startPx >= width * 0.2) {
        foundBand = true;
        minLeft = Math.min(minLeft, span.startPx);
        maxRight = Math.max(maxRight, span.endPx);
      }
    }

    const x0 = foundBand ? Math.max(0, minLeft - 24) : 0;
    const x1 = foundBand ? Math.min(width, maxRight + 24) : width;

    const rowSpan = longestContiguousSpan(rowSamples, step, 0.32);
    const hasRows = rowSpan.maxVal >= 2 && rowSpan.endPx > rowSpan.startPx;
    const y0 = hasRows ? Math.max(0, rowSpan.startPx - 24) : 0;
    const y1 = hasRows ? Math.min(height, rowSpan.endPx + 24) : height;

    const cropW = Math.min(width - x0, Math.max(Math.min(200, width), x1 - x0));
    const cropH = Math.min(height - y0, Math.max(Math.min(200, height), y1 - y0));

    return { x: x0, y: y0, width: cropW, height: cropH };
  }

  static applyGrayscaleContrast(
    px: Uint8ClampedArray,
    width: number,
    height: number,
  ): void {
    const histogram = new Uint32Array(256);

    for (let i = 0; i < px.length; i += 4) {
      const r = px[i];
      const g = px[i + 1];
      const b = px[i + 2];
      // Suppress colored tablecloth/background without erasing dark colored ink (e.g. #166534 green totals)
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      if (maxC - minC > 42 && minC > 65) {
        px[i] = 250;
        px[i + 1] = 250;
        px[i + 2] = 250;
        histogram[250] += 1;
        continue;
      }
      const lum = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      px[i] = lum;
      px[i + 1] = lum;
      px[i + 2] = lum;
      histogram[lum] += 1;
    }

    // Compute 1.5th and 96th percentile for gentle autocontrast
    const totalPixels = width * height;
    const lowTarget = totalPixels * 0.015;
    const highTarget = totalPixels * 0.96;
    let cum = 0;
    let pLow = 0;
    let pHigh = 255;

    for (let v = 0; v < 256; v += 1) {
      cum += histogram[v];
      if (cum <= lowTarget) pLow = v;
      if (cum <= highTarget) pHigh = v;
    }

    const range = Math.max(20, pHigh - pLow);
    for (let i = 0; i < px.length; i += 4) {
      let norm = ((px[i] - pLow) * 255) / range;
      // Gentle contrast boost that preserves thin decimal digits and commas
      norm = Math.max(0, Math.min(255, norm));
      const boosted = norm < 145 ? norm * 0.86 : Math.min(255, norm * 1.06);
      const val = Math.round(boosted);
      px[i] = val;
      px[i + 1] = val;
      px[i + 2] = val;
    }
  }

  static async process(file: Blob): Promise<PreprocessedImageResult> {
    const img = await loadImageElement(file);
    const targetWidth = Math.min(1650, Math.max(1000, img.naturalWidth));
    const scale = targetWidth / img.naturalWidth;
    const width = Math.round(img.naturalWidth * scale);
    const height = Math.round(img.naturalHeight * scale);

    const originalCanvas = document.createElement('canvas');
    originalCanvas.width = width;
    originalCanvas.height = height;
    const origCtx = originalCanvas.getContext('2d', { willReadFrequently: true });
    if (!origCtx) {
      throw new Error('Canvas 2D context unavailable.');
    }
    origCtx.drawImage(img, 0, 0, width, height);

    const imgData = origCtx.getImageData(0, 0, width, height);
    const cropBox = this.computePaperBoundingBox(imgData.data, width, height);

    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = cropBox.width;
    cropCanvas.height = cropBox.height;
    const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
    if (!cropCtx) {
      throw new Error('Crop canvas 2D context unavailable.');
    }
    cropCtx.drawImage(
      originalCanvas,
      cropBox.x,
      cropBox.y,
      cropBox.width,
      cropBox.height,
      0,
      0,
      cropBox.width,
      cropBox.height,
    );

    const cropData = cropCtx.getImageData(0, 0, cropBox.width, cropBox.height);
    this.applyGrayscaleContrast(cropData.data, cropBox.width, cropBox.height);
    cropCtx.putImageData(cropData, 0, 0);

    const ocrBlob = await new Promise<Blob>((resolve, reject) => {
      cropCanvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('Failed to encode OCR PNG'))),
        'image/png',
      );
    });

    // Generate compact thumbnail for UI preview
    const thumbCanvas = document.createElement('canvas');
    const thumbW = 360;
    const thumbH = Math.round((cropBox.height / cropBox.width) * thumbW);
    thumbCanvas.width = thumbW;
    thumbCanvas.height = thumbH;
    const thumbCtx = thumbCanvas.getContext('2d');
    thumbCtx?.drawImage(
      originalCanvas,
      cropBox.x,
      cropBox.y,
      cropBox.width,
      cropBox.height,
      0,
      0,
      thumbW,
      thumbH,
    );
    const thumbnailDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.72);

    return {
      ocrBlob,
      thumbnailDataUrl,
      originalCanvas,
      cropBox,
    };
  }
}
