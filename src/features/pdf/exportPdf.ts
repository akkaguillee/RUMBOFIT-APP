import type { Accent } from '@/app/theme';
import extrabold from '@/assets/fonts/pdf/inter-extrabold.woff?url';
import italic from '@/assets/fonts/pdf/inter-italic.woff?url';
import regular from '@/assets/fonts/pdf/inter-regular.woff?url';
import semibold from '@/assets/fonts/pdf/inter-semibold.woff?url';
import display from '@/assets/fonts/pdf/krophed.woff?url';
import hand from '@/assets/fonts/pdf/baby-girl.woff?url';
import { pdfFileName, type PrintablePlan } from '@/domain/plan/printable';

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

export async function makePdf(plan: PrintablePlan, accent: Accent, opts: { ticks: boolean }): Promise<MadePdf> {
  const [lib, ...data] = await Promise.all([
    import('./planPdf'),
    bytes(regular),
    bytes(semibold),
    bytes(extrabold),
    bytes(italic),
    bytes(display),
    bytes(hand),
    bytes(rumbi('cover', accent)),
    bytes(rumbi('front', accent)),
  ]);
  const [r, s, x, i, d, h, cover, front] = data as ArrayBuffer[];
  const out = await lib.renderPlanPdf(
    plan,
    { regular: r!, semibold: s!, extrabold: x!, italic: i!, display: d!, hand: h!, rumbiCover: cover!, rumbiFront: front! },
    { ticks: opts.ticks, theme: lib.PDF_THEMES[accent] ?? lib.PDF_THEMES.violeta },
  );
  return { file: new File([out.bytes as BlobPart], pdfFileName(plan.title), { type: 'application/pdf' }), pages: out.pages };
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
