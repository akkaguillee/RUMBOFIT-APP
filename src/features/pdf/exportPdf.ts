import type { Accent } from '@/app/theme';
import extrabold from '@/assets/fonts/pdf/inter-extrabold.woff?url';
import italic from '@/assets/fonts/pdf/inter-italic.woff?url';
import regular from '@/assets/fonts/pdf/inter-regular.woff?url';
import semibold from '@/assets/fonts/pdf/inter-semibold.woff?url';
import display from '@/assets/fonts/pdf/krophed.woff?url';
import hand from '@/assets/fonts/pdf/baby-girl.woff?url';
import { photosPdfName, type PrintablePhotos } from '@/domain/photos';
import { pdfFileName, type PrintablePlan } from '@/domain/plan/printable';
import type { PdfAssets } from './kit';

/**
 * Makes the PDF on the device and hands it over: the system share sheet
 * where it takes files (Guardar en Archivos, Imprimir, WhatsApp…), a download
 * otherwise. The PDF library and the fonts load only when a PDF is made.
 */

const RUMBI = import.meta.glob('../../assets/pdf/rumbi-*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const rumbi = (pose: 'cover' | 'front', accent: Accent) => RUMBI[`../../assets/pdf/rumbi-${pose}-${accent}.png`] ?? RUMBI[`../../assets/pdf/rumbi-${pose}-violeta.png`]!;

async function bytes(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('No se pudieron cargar los recursos del PDF. Comprueba la conexión y vuelve a probar.');
  return res.arrayBuffer();
}

export interface MadePdf {
  file: File;
  pages: number;
}

/** The fonts and Rumbi in the accent, fetched when a PDF is made. */
async function loadAssets(accent: Accent): Promise<PdfAssets> {
  const [r, s, x, i, d, h, cover, front] = await Promise.all([regular, semibold, extrabold, italic, display, hand, rumbi('cover', accent), rumbi('front', accent)].map(bytes));
  return { regular: r!, semibold: s!, extrabold: x!, italic: i!, display: d!, hand: h!, rumbiCover: cover!, rumbiFront: front! };
}

export async function makePdf(plan: PrintablePlan, accent: Accent, opts: { ticks: boolean }): Promise<MadePdf> {
  const [lib, assets] = await Promise.all([import('./planPdf'), loadAssets(accent)]);
  const out = await lib.renderPlanPdf(plan, assets, { ticks: opts.ticks, theme: lib.PDF_THEMES[accent] ?? lib.PDF_THEMES.violeta });
  return { file: new File([out.bytes as BlobPart], pdfFileName(plan.title), { type: 'application/pdf' }), pages: out.pages };
}

// ── Progress photos ──────────────────────────────────────────────────────

const fromDataUrl = (url: string) => Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0));

/** Light copies for the small photos, kept while the app is open (made again only for new photos). */
const thumbs = new Map<string, Promise<Uint8Array>>();
const THUMB_SIDE = 640;

async function thumbOf(id: number, image: string, full: Uint8Array): Promise<Uint8Array> {
  const key = `${id}:${image.length}`;
  let t = thumbs.get(key);
  if (!t) {
    t = (async () => {
      if (typeof createImageBitmap !== 'function') return full;
      const bmp = await createImageBitmap(new Blob([full as BlobPart], { type: 'image/jpeg' }));
      const s = THUMB_SIDE / Math.max(bmp.width, bmp.height);
      if (s >= 1) {
        bmp.close();
        return full;
      }
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(bmp.width * s);
      canvas.height = Math.round(bmp.height * s);
      const ctx = canvas.getContext('2d');
      if (!ctx) return full;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      bmp.close();
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.8));
      return blob ? new Uint8Array(await blob.arrayBuffer()) : full;
    })().catch(() => full);
    if (thumbs.size > 400) thumbs.clear();
    thumbs.set(key, t);
  }
  return t;
}

/** The evolution PDF, made on the device from the photos as saved: nothing is uploaded. */
export async function makePhotosPdf(data: PrintablePhotos, accent: Accent, today: string): Promise<MadePdf> {
  const photos = data.sessions.flatMap((s) => Object.values(s.photos).filter((p) => p?.id !== undefined)).map((p) => p!);
  const full = new Map(photos.map((p) => [p.id!, fromDataUrl(p.image)]));
  const [lib, themes, assets, small] = await Promise.all([
    import('./photosPdf'),
    import('./themes'),
    loadAssets(accent),
    Promise.all(photos.map(async (p) => [p.id!, await thumbOf(p.id!, p.image, full.get(p.id!)!)] as const)),
  ]);
  const out = await lib.renderPhotosPdf(data, { full, thumb: new Map(small) }, assets, { theme: themes.PDF_THEMES[accent] ?? themes.PDF_THEMES.violeta });
  return { file: new File([out.bytes as BlobPart], photosPdfName(today), { type: 'application/pdf' }), pages: out.pages };
}

export function canShareFile(file: File): boolean {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  return typeof nav.share === 'function' && !!nav.canShare?.({ files: [file] });
}

/** Opens the share sheet; false when the person closed it. */
export async function sharePdf(file: File, title: string): Promise<boolean> {
  try {
    await navigator.share({ files: [file], title });
    return true;
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return false;
    throw e;
  }
}

export function downloadPdf(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
