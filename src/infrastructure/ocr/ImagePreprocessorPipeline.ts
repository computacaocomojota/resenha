export interface PreprocessedImageResult {
  ocrBlob: Blob;
  thumbnailDataUrl: string;
  originalCanvas: HTMLCanvasElement;
  cropBox: { x: number; y: number; width: number; height: number };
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

function bestContiguousSpan(
  samples: number[],
  step: number,
  thresholdRatio: number,
  totalSize: number,
): [number, number] {
  const maxVal = Math.max(...samples, 1);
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

  if (bestEnd <= bestStart) {
    return [0, totalSize];
  }
  return [
    Math.max(0, bestStart * step - 16),
    Math.min(totalSize, bestEnd * step + 16),
  ];
}

/**
 * Pipeline Pattern preprocessing receipt photos in HTML5 Canvas:
 * 1. Resize to optimal OCR width (~1600px) preserving aspect ratio.
 * 2. Per-band paper detection to isolate receipt paper from patterned/colored backgrounds.
 * 3. Grayscale + percentile contrast stretch + mild local contrast boost.
 */
export class ImagePreprocessorPipeline {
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
    const data = imgData.data;

    // Step 2: Detect neutral bright receipt paper vs warm/patterned background
    const step = 4;
    const colSamples = new Array<number>(Math.ceil(width / step)).fill(0);
    const rowSamples = new Array<number>(Math.ceil(height / step)).fill(0);

    for (let y = 16; y < height - 16; y += step) {
      for (let x = 16; x < width - 16; x += step) {
        const idx = (y * width + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);

        if (r > 135 && g > 135 && b > 135 && maxC - minC < 28) {
          // Verify horizontal neighbors aren't strongly colored checks
          const idxL = (y * width + (x - 16)) * 4;
          const idxR = (y * width + (x + 16)) * 4;
          const warmL = Math.abs(data[idxL] - data[idxL + 2]);
          const warmR = Math.abs(data[idxR] - data[idxR + 2]);
          if (warmL < 32 && warmR < 32) {
            colSamples[Math.floor(x / step)] += 1;
            rowSamples[Math.floor(y / step)] += 1;
          }
        }
      }
    }

    const [x0, x1] = bestContiguousSpan(colSamples, step, 0.38, width);
    const [y0, y1] = bestContiguousSpan(rowSamples, step, 0.35, height);
    const cropW = Math.max(200, x1 - x0);
    const cropH = Math.max(200, y1 - y0);

    const cropCanvas = document.createElement('canvas');
    cropCanvas.width = cropW;
    cropCanvas.height = cropH;
    const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
    if (!cropCtx) {
      throw new Error('Crop canvas 2D context unavailable.');
    }
    cropCtx.drawImage(originalCanvas, x0, y0, cropW, cropH, 0, 0, cropW, cropH);

    // Step 3: Suppress remaining background border & apply grayscale contrast stretch
    const cropData = cropCtx.getImageData(0, 0, cropW, cropH);
    const px = cropData.data;
    const histogram = new Uint32Array(256);

    for (let i = 0; i < px.length; i += 4) {
      const r = px[i];
      const g = px[i + 1];
      const b = px[i + 2];
      // If clearly colored background pixel (e.g. maroon/brown tablecloth edge), whiten it
      const maxC = Math.max(r, g, b);
      const minC = Math.min(r, g, b);
      if (maxC - minC > 34) {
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

    // Compute 2nd and 96th percentile for clean autocontrast
    const totalPixels = cropW * cropH;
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
      // Gentle S-curve contrast boost for faint thermal ink
      norm = Math.max(0, Math.min(255, norm));
      const boosted = norm < 145 ? norm * 0.86 : Math.min(255, norm * 1.06);
      const val = Math.round(boosted);
      px[i] = val;
      px[i + 1] = val;
      px[i + 2] = val;
    }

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
    const thumbH = Math.round((cropH / cropW) * thumbW);
    thumbCanvas.width = thumbW;
    thumbCanvas.height = thumbH;
    const thumbCtx = thumbCanvas.getContext('2d');
    thumbCtx?.drawImage(originalCanvas, x0, y0, cropW, cropH, 0, 0, thumbW, thumbH);
    const thumbnailDataUrl = thumbCanvas.toDataURL('image/jpeg', 0.72);

    return {
      ocrBlob,
      thumbnailDataUrl,
      originalCanvas,
      cropBox: { x: x0, y: y0, width: cropW, height: cropH },
    };
  }
}
