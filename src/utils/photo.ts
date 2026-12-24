/** Turns a chosen picture into a small square JPEG. Redrawing it also drops hidden details such as where it was taken. */
export const PHOTO_PX = 256;
/** Longest data URL the database accepts (firestore.rules checks the same number). */
export const PHOTO_MAX = 60_000;

export interface Crop { /** 1 = the shorter side fills the square. */ zoom: number; /** Centre of the square, as a share of the picture (0..1). */ cx: number; cy: number }

/** The square to cut out, in picture pixels, kept inside the picture. */
export function cropSquare(w: number, h: number, c: Crop): { x: number; y: number; size: number } {
  const size = Math.min(w, h) / Math.max(1, c.zoom);
  const clamp = (v: number, max: number) => Math.min(Math.max(0, v), max);
  return { x: clamp(c.cx * w - size / 2, w - size), y: clamp(c.cy * h - size / 2, h - size), size };
}

export async function openPicture(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error('unreadable')); img.src = url; });
    if (!img.naturalWidth) throw new Error('unreadable');
    return img;
  } catch (e) { URL.revokeObjectURL(url); throw e; }
}

export function drawCrop(canvas: HTMLCanvasElement, img: HTMLImageElement, c: Crop) {
  const g = canvas.getContext('2d')!;
  const s = cropSquare(img.naturalWidth, img.naturalHeight, c);
  g.imageSmoothingQuality = 'high';
  g.fillStyle = '#fff'; // JPEG has no transparency
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, s.x, s.y, s.size, s.size, 0, 0, canvas.width, canvas.height);
}

export function encodePhoto(img: HTMLImageElement, c: Crop): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = PHOTO_PX;
  drawCrop(canvas, img, c);
  for (const q of [0.82, 0.7, 0.55, 0.4]) {
    const url = canvas.toDataURL('image/jpeg', q);
    if (url.length <= PHOTO_MAX) return url;
  }
  throw new Error('too big');
}
