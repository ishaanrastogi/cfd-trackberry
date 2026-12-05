import { toBlob } from 'html-to-image';
import { downloadBlob } from '../utils/csv';

/** Render a DOM node (result card) to a PNG blob. */
export async function nodeToPng(node: HTMLElement): Promise<Blob> {
  const blob = await toBlob(node, { pixelRatio: 2, cacheBust: true, backgroundColor: '#0a0a0b' });
  if (!blob) throw new Error('Could not render image');
  return blob;
}

export async function sharePng(blob: Blob, filename: string, title: string, text: string): Promise<'shared' | 'downloaded'> {
  const file = new File([blob], filename, { type: 'image/png' });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title, text });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared';
    }
  }
  downloadBlob(blob, filename);
  return 'downloaded';
}

export function savePng(blob: Blob, filename: string): void {
  downloadBlob(blob, filename);
}
