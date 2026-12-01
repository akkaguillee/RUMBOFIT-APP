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
