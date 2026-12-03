import fontkit from '@pdf-lib/fontkit';
import {
  PDFDocument,
  PDFOperator,
  PDFOperatorNames,
  appendBezierCurve,
  clip,
  closePath,
  drawSvgPath,
  endPath,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setCharacterSpacing,
  type Color,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import { RUNNER_VIEWBOX, WORDMARK_TEXT_VIEWBOX, runnerPaths, wordmarkPaths } from '@/brand/logoPaths';
import { fitsKrophed } from '@/brand/krophed';
import type { PdfTheme } from './themes';

/**
 * What every RUMBO PDF shares: the A4 page, the palette from the app's accent,
 * the brand fonts, text helpers and a small canvas (text, shapes, the logo,
 * photos clipped to rounded corners, soft lights).
 */

// ── Page and palette ─────────────────────────────────────────────────────

export const W = 595.28;
export const H = 841.89;
export const M = 40;
export const CW = W - 2 * M;
export const FOOT = 52;
export const BAND = 222;

export const hex = (h: string): Color => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
export const mixHex = (a: string, b: string, t: number): Color => {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const m = (i: number) => (ch(a, i) * t + ch(b, i) * (1 - t)) / 255;
  return rgb(m(0), m(1), m(2));
};

export function paletteOf(t: PdfTheme) {
  return {
    ink: hex(t.greys[0]),
    ink2: hex(t.greys[1]),
    muted: hex(t.greys[2]),
    faint: hex(t.greys[3]),
    accent: hex(t.accent),
    on: hex(t.on),
    text: hex(t.text),
    title: hex(t.title),
    bandText: hex(t.bandText),
    tint: mixHex(t.accent, '#ffffff', 0.07),
    tint2: mixHex(t.accent, '#ffffff', 0.15),
    rule: mixHex(t.text, '#ffffff', 0.13),
    box: mixHex(t.text, '#ffffff', 0.32),
    white: rgb(1, 1, 1),
  };
}
export type Palette = ReturnType<typeof paletteOf>;

export interface Fonts {
  regular: PDFFont;
  semibold: PDFFont;
  extrabold: PDFFont;
  italic: PDFFont;
  display: PDFFont;
  hand: PDFFont;
}

// ── Text helpers ─────────────────────────────────────────────────────────

const REPLACE: Record<string, string> = { '≈': '~', '→': '->', '←': '<-', '≤': '<=', '≥': '>=', ' ': ' ', ' ': ' ', ' ': ' ', '\t': ' ' };
const charsets = new WeakMap<PDFFont, Set<number>>();

/** Keeps only what the font can draw (emoji and rare symbols would print as boxes). */
export function clean(font: PDFFont, text: string): string {
  let set = charsets.get(font);
  if (!set) {
    set = new Set(font.getCharacterSet());
    charsets.set(font, set);
  }
  let out = '';
  for (const ch of text.replace(/\s*\n\s*/g, ' ')) {
    const r = REPLACE[ch] ?? ch;
    for (const c of r) if (set.has(c.codePointAt(0)!)) out += c;
  }
  return out.replace(/ {2,}/g, ' ').trim();
}

export const widthOf = (font: PDFFont, text: string, size: number, spacing = 0) => font.widthOfTextAtSize(text, size) + Math.max(0, [...text].length - 1) * spacing;

export function wrap(font: PDFFont, text: string, size: number, max: number): string[] {
  const words = clean(font, text).split(' ').filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (widthOf(font, next, size) <= max) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    // A single word wider than the column is cut where it fits.
    let rest = word;
    while (widthOf(font, rest, size) > max) {
      let cut = rest.length - 1;
      while (cut > 1 && widthOf(font, rest.slice(0, cut), size) > max) cut--;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    line = rest;
  }
  if (line) lines.push(line);
  return lines;
}

/** Shortens a line with "…" so it fits. */
export function fit(font: PDFFont, text: string, size: number, max: number): string {
  let t = clean(font, text);
  if (widthOf(font, t, size) <= max) return t;
  while (t.length > 1 && widthOf(font, `${t}…`, size) > max) t = t.slice(0, -1).trimEnd();
  return `${t}…`;
}

// ── Drawing ──────────────────────────────────────────────────────────────

export class Canvas {
  page!: PDFPage;
  pages: PDFPage[] = [];
  constructor(
    private doc: PDFDocument,
    readonly f: Fonts,
    readonly k: Palette,
  ) {}

  add() {
    this.page = this.doc.addPage([W, H]);
    this.pages.push(this.page);
  }

  save() {
    return this.doc.save();
  }

  /** Text with its baseline at `y` from the top of the page. */
  text(t: string, x: number, y: number, font: PDFFont, size: number, color: Color, opts: { spacing?: number; align?: 'left' | 'right' | 'center'; opacity?: number } = {}) {
    const s = clean(font, t);
    if (!s) return 0;
    const spacing = opts.spacing ?? 0;
    const w = widthOf(font, s, size, spacing);
    const dx = opts.align === 'right' ? -w : opts.align === 'center' ? -w / 2 : 0;
    if (spacing) this.page.pushOperators(setCharacterSpacing(spacing));
    this.page.drawText(s, { x: x + dx, y: H - y, size, font, color, opacity: opts.opacity });
    if (spacing) this.page.pushOperators(setCharacterSpacing(0));
    return w;
  }

  rect(x: number, y: number, w: number, h: number, color: Color, opacity?: number) {
    this.page.drawRectangle({ x, y: H - y - h, width: w, height: h, color, opacity });
  }

  /** Rounded rectangle; `y` is its top edge. */
  round(x: number, y: number, w: number, h: number, r: number, fill?: Color, stroke?: Color, opts: { opacity?: number; width?: number } = {}) {
    const rr = Math.min(r, w / 2, h / 2);
    const d = `M ${rr} 0 H ${w - rr} A ${rr} ${rr} 0 0 1 ${w} ${rr} V ${h - rr} A ${rr} ${rr} 0 0 1 ${w - rr} ${h} H ${rr} A ${rr} ${rr} 0 0 1 0 ${h - rr} V ${rr} A ${rr} ${rr} 0 0 1 ${rr} 0 Z`;
    this.page.drawSvgPath(d, { x, y: H - y, color: fill, borderColor: stroke, borderWidth: stroke ? (opts.width ?? 0.8) : undefined, opacity: opts.opacity, borderOpacity: opts.opacity });
  }

  circle(cx: number, cy: number, r: number, fill: Color, opacity?: number) {
    this.page.drawCircle({ x: cx, y: H - cy, size: r, color: fill, opacity });
  }

  line(x1: number, y1: number, x2: number, y2: number, color: Color, width = 0.7) {
    this.page.drawLine({ start: { x: x1, y: H - y1 }, end: { x: x2, y: H - y2 }, color, thickness: width });
  }

  image(img: PDFImage, x: number, y: number, w: number) {
    const h = (w * img.height) / img.width;
    this.page.drawImage(img, { x, y: H - y - h, width: w, height: h });
    return h;
  }

  /** An SVG path filled even-odd (the logo's letters have holes). */
  path(d: string, x: number, y: number, scale: number, color: Color) {
    const ops = drawSvgPath(d, { x, y: H - y, scale, color, borderColor: undefined, borderWidth: 0 });
    this.page.pushOperators(...ops.map((op) => (op.toString().trim() === 'f' ? PDFOperator.of(PDFOperatorNames.FillEvenOdd) : op)));
  }

  /** The runner and the wordmark; `h` is the runner's height. */
  logo(x: number, y: number, h: number, color: Color, withWord = true) {
    const [rx, ry, , rh] = RUNNER_VIEWBOX.split(' ').map(Number) as [number, number, number, number];
    const s = h / rh;
    for (const d of [...runnerPaths.speedLines, runnerPaths.leg, runnerPaths.body, runnerPaths.head]) this.path(d, x - rx * s, y - ry * s, s, color);
    if (!withWord) return;
    const [wx, wy, , wh] = WORDMARK_TEXT_VIEWBOX.split(' ').map(Number) as [number, number, number, number];
    const wordH = h * 0.56;
    const ws = wordH / wh;
    const left = x + (2040 * s) + h * 0.32;
    const top = y + (h - wordH) / 2;
    for (const d of wordmarkPaths.letters) this.path(d, left - wx * ws, top - wy * ws, ws, color);
  }

  /** A section label: Krophed when it can set the words, the sans otherwise. */
  label(t: string, x: number, y: number, color: Color, ruleTo?: number) {
    const upper = t.toUpperCase();
    const w = fitsKrophed(upper) ? this.text(upper, x, y, this.f.display, 9.5, color, { spacing: 1.6 }) : this.text(upper, x, y, this.f.semibold, 8, color, { spacing: 1.4 });
    if (ruleTo) this.line(x + w + 10, y - 3.2, ruleTo, y - 3.2, this.k.rule, 0.8);
  }

  /** A soft light: rings fading out from the centre. */
  glow(cx: number, cy: number, r: number, color: Color, strength = 0.05) {
    for (let i = 8; i >= 1; i--) this.circle(cx, cy, (r * i) / 8, color, strength);
  }

  /** A rounded-rectangle clip, in page coordinates (`y` is the top edge); call unclip() after drawing. */
  clipRound(x: number, y: number, w: number, h: number, r: number) {
    const k = 0.5523 * r;
    const top = H - y;
    const bottom = H - y - h;
    this.page.pushOperators(
      pushGraphicsState(),
      moveTo(x + r, top),
      lineTo(x + w - r, top),
      appendBezierCurve(x + w - r + k, top, x + w, top - r + k, x + w, top - r),
      lineTo(x + w, bottom + r),
      appendBezierCurve(x + w, bottom + r - k, x + w - r + k, bottom, x + w - r, bottom),
      lineTo(x + r, bottom),
      appendBezierCurve(x + r - k, bottom, x, bottom + r - k, x, bottom + r),
      lineTo(x, top - r),
      appendBezierCurve(x, top - r + k, x + r - k, top, x + r, top),
      closePath(),
      clip(),
      endPath(),
    );
  }

  unclip() {
    this.page.pushOperators(popGraphicsState());
  }

  /** An image filling the box (cropped like CSS object-fit: cover), with rounded corners. */
  cover(img: PDFImage, x: number, y: number, w: number, h: number, r: number) {
    const s = Math.max(w / img.width, h / img.height);
    const iw = img.width * s;
    const ih = img.height * s;
    this.clipRound(x, y, w, h, r);
    this.page.drawImage(img, { x: x + (w - iw) / 2, y: H - y - h + (h - ih) / 2, width: iw, height: ih });
    this.unclip();
  }
}

export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ── Document, cover band, running header and footer ─────────────────────

export interface PdfAssets {
  regular: ArrayBuffer | Uint8Array;
  semibold: ArrayBuffer | Uint8Array;
  extrabold: ArrayBuffer | Uint8Array;
  italic: ArrayBuffer | Uint8Array;
  /** Krophed, the wordmark face (capitals only). */
  display: ArrayBuffer | Uint8Array;
  /** 212 Baby Girl, Rumbi's handwriting. */
  hand: ArrayBuffer | Uint8Array;
  /** Rumbi in the accent: the playful one for the cover, the calm one for the sign-off. */
  rumbiCover: ArrayBuffer | Uint8Array;
  rumbiFront: ArrayBuffer | Uint8Array;
}

/** A new A4 document with the brand fonts and Rumbi embedded, ready to draw. */
export async function startDoc(assets: PdfAssets, theme: PdfTheme, meta: { title: string; author?: string; subject: string }) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const [regular, semibold, extrabold, italic, display, hand] = await Promise.all([
    doc.embedFont(assets.regular, { subset: true }),
    doc.embedFont(assets.semibold, { subset: true }),
    doc.embedFont(assets.extrabold, { subset: true }),
    doc.embedFont(assets.italic, { subset: true }),
    doc.embedFont(assets.display, { subset: true }),
    doc.embedFont(assets.hand, { subset: true }),
  ]);
  const [cover, front] = await Promise.all([doc.embedPng(assets.rumbiCover), doc.embedPng(assets.rumbiFront)]);
  doc.setTitle(meta.title);
  doc.setAuthor(meta.author || 'RUMBO');
  doc.setSubject(meta.subject);
  doc.setCreator('RUMBO');
  doc.setProducer('RUMBO');
  doc.setLanguage('es-ES');
  const c = new Canvas(doc, { regular, semibold, extrabold, italic, display, hand }, paletteOf(theme));
  return { doc, c, cover, front };
}

/** A four-pointed sparkle centred on (cx, cy). */
export function sparkle(c: Canvas, cx: number, cy: number, r: number, color: Color, opacity = 0.8) {
  const k = r * 0.16;
  const d = `M 0 ${-r} C ${k} ${-k} ${k} ${-k} ${r} 0 C ${k} ${k} ${k} ${k} 0 ${r} C ${-k} ${k} ${-k} ${k} ${-r} 0 C ${-k} ${-k} ${-k} ${-k} 0 ${-r} Z`;
  c.page.drawSvgPath(d, { x: cx, y: H - cy, color, opacity });
}

/**
 * The first page's header band: the accent gradient with its lights, the
 * logo and date, a kicker, the title, facts as chips and Rumbi with a note
 * in his handwriting. Returns where the page's content starts.
 */
export function coverBand(
  c: Canvas,
  theme: PdfTheme,
  rumbi: PDFImage,
  o: { date: string; kicker: string; title: string; owner?: string; facts: string[]; bubble: [string, string]; lights?: boolean },
): number {
  const { regular, semibold, extrabold, hand } = c.f;
  c.add();
  for (let i = 0; i < 160; i++) c.rect((W / 160) * i, 0, W / 160 + 0.6, BAND, mixHex(theme.bandTo, theme.bandFrom, i / 159));
  c.circle(W - 70, 36, 118, c.k.bandText, 0.1);
  c.circle(W * 0.46, -36, 84, c.k.bandText, 0.07);
  if (o.lights) {
    // Soft lights (kept inside the band) and a few sparkles around Rumbi.
    c.clipRound(0, 0, W, BAND, 0);
    c.glow(W - 118, BAND - 70, 92, c.k.white, 0.035);
    c.glow(M + 40, BAND + 10, 120, c.k.bandText, 0.03);
    c.unclip();
    for (const [x, y, r, a] of [
      [W - 196, 70, 6.5, 0.85],
      [W - 52, 118, 4.5, 0.7],
      [W - 228, 150, 3.5, 0.55],
      [W * 0.52, 40, 3, 0.5],
    ] as const)
      sparkle(c, x, y, r, c.k.white, a);
  }
  c.logo(M, 34, 20, c.k.white);
  c.text(o.date, W - M, 48, regular, 8.5, c.k.bandText, { align: 'right' });

  c.label(o.kicker, M, 92, c.k.bandText);
  const titleW = 284;
  let size = 28;
  let title = wrap(extrabold, o.title, size, titleW);
  while (title.length > 2 && size > 19) {
    size -= 1;
    title = wrap(extrabold, o.title, size, titleW);
  }
  title = title.slice(0, 3);
  let y = 92 + 12 + size;
  for (const ln of title) {
    c.text(ln, M, y, extrabold, size, c.k.white);
    y += size * 1.1;
  }
  if (o.owner) c.text(`Para ${o.owner}`, M, y + 1, semibold, 9.5, c.k.bandText);

  // Facts as chips along the bottom of the band.
  let fx = M;
  const fy = BAND - 38;
  for (const f of o.facts) {
    const w = widthOf(semibold, clean(semibold, f), 8) + 20;
    if (fx + w > M + 372) break;
    c.round(fx, fy, w, 20, 10, c.k.white, undefined, { opacity: 0.16 });
    c.text(f, fx + 10, fy + 13.4, semibold, 8, c.k.white);
    fx += w + 6;
  }

  // Rumbi with a handwritten note.
  const rumbiW = 124;
  const rumbiX = W - M - rumbiW + 6;
  const rumbiH = (rumbiW * rumbi.height) / rumbi.width;
  c.image(rumbi, rumbiX, BAND - 16 - rumbiH, rumbiW);
  const bw = Math.max(...o.bubble.map((b) => widthOf(hand, clean(hand, b), 15))) + 22;
  const bx = rumbiX - bw - 12;
  const by = BAND - 16 - rumbiH - 6;
  c.round(bx, by, bw, 44, 14, c.k.white);
  c.page.drawSvgPath('M 0 0 L 14 6 L 0 13 Z', { x: bx + bw - 2, y: H - (by + 16), color: c.k.white });
  c.text(o.bubble[0], bx + bw / 2, by + 19, hand, 15, c.k.title, { align: 'center' });
  c.text(o.bubble[1], bx + bw / 2, by + 35, hand, 15, c.k.title, { align: 'center' });
  return BAND + 26;
}

/** A following page: the small logo, the title and a rule. Returns where its content starts. */
export function runningHeader(c: Canvas, title: string): number {
  c.add();
  c.logo(M, 28, 12, c.k.text);
  c.text(fit(c.f.semibold, title, 8.5, 300), W - M, 37, c.f.semibold, 8.5, c.k.muted, { align: 'right' });
  c.line(M, 50, W - M, 50, c.k.rule, 0.8);
  return 68;
}

/** The footer on every page: the brand, the title and the page count. */
export function footers(c: Canvas, title: string) {
  c.pages.forEach((p, i) => {
    c.page = p;
    c.line(M, H - 34, W - M, H - 34, c.k.rule, 0.6);
    c.logo(M, H - 26.5, 8, c.k.faint, false);
    c.text(fit(c.f.regular, `RUMBO  ·  ${title}`, 7.5, 360), M + 16, H - 20, c.f.regular, 7.5, c.k.faint);
    c.text(`Página ${i + 1} de ${c.pages.length}`, W - M, H - 20, c.f.regular, 7.5, c.k.faint, { align: 'right' });
  });
}
