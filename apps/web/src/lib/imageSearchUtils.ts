/** Client-side image prep for camera/visual product search: resize to ~640px JPEG + optional BarcodeDetector pre-check */

export interface PreparedSearchImage {
  dataUrl: string;
  previewUrl: string;
  barcode: string | null;
}

const MAX_DIMENSION = 640;
const JPEG_QUALITY = 0.8;

interface BrowserBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue?: string }>>;
}

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BrowserBarcodeDetector;

async function detectBarcodeFromSource(source: ImageBitmapSource): Promise<string | null> {
  const Ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (!Ctor) return null;

  try {
    const detector = new Ctor({
      formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'],
    });
    const hits = await detector.detect(source);
    const value = hits.find((h) => typeof h.rawValue === 'string' && h.rawValue.trim().length >= 3)?.rawValue;
    return value ? value.trim() : null;
  } catch {
    return null;
  }
}

function loadImageElement(file: File): Promise<{ img: HTMLImageElement; objectUrl: string }> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, objectUrl });
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not read the selected image'));
    };
    img.src = objectUrl;
  });
}

export async function prepareSearchImage(file: File): Promise<PreparedSearchImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a photo (JPG, PNG, or WebP).');
  }

  let width = 0;
  let height = 0;
  let barcode: string | null = null;
  let drawSource: CanvasImageSource;
  let cleanup: () => void = () => {};

  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
      drawSource = bitmap;
      barcode = await detectBarcodeFromSource(bitmap);
      cleanup = () => bitmap.close();
    } catch {
      const { img, objectUrl } = await loadImageElement(file);
      width = img.naturalWidth || img.width;
      height = img.naturalHeight || img.height;
      drawSource = img;
      barcode = await detectBarcodeFromSource(img);
      cleanup = () => URL.revokeObjectURL(objectUrl);
    }
  } else {
    const { img, objectUrl } = await loadImageElement(file);
    width = img.naturalWidth || img.width;
    height = img.naturalHeight || img.height;
    drawSource = img;
    barcode = await detectBarcodeFromSource(img);
    cleanup = () => URL.revokeObjectURL(objectUrl);
  }

  try {
    const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height, 1));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available in this browser');

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(drawSource, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    return {
      dataUrl,
      previewUrl: dataUrl,
      barcode,
    };
  } finally {
    cleanup();
  }
}
