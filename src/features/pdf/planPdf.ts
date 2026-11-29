import fontkit from '@pdf-lib/fontkit';
import {
  PDFDocument,
  PDFOperator,
  PDFOperatorNames,
  drawSvgPath,
  rgb,
  setCharacterSpacing,
  type Color,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import { RUNNER_VIEWBOX, WORDMARK_TEXT_VIEWBOX, runnerPaths, wordmarkPaths } from '@/brand/logoPaths';
import { fitsKrophed } from '@/brand/krophed';
import type { Accent } from '@/app/theme';
import { daysText, type PrintablePlan, type PrintExercise, type PrintRoutine } from '@/domain/plan/printable';

/**
 * Draws a plan as an A4 PDF in RUMBO's identity: the header in the app's accent with the
 * logo and Rumbi, the week, each routine with numbered exercises, sets,
 * loads, rests, cues and boxes to tick at the gym, and Rumbi's sign-off.
 * Everything is drawn on the device; nothing is sent anywhere.
 */

export interface PdfAssets {
  regular: ArrayBuffer | Uint8Array;
  semibold: ArrayBuffer | Uint8Array;
  extrabold: ArrayBuffer | Uint8Array;
  italic: ArrayBuffer | Uint8Array;
  /** Krophed, the wordmark face (capitals only). */
  display: ArrayBuffer | Uint8Array;
  /** 212 Baby Girl, Rumbi's handwriting. */
  hand: ArrayBuffer | Uint8Array;
  /** Rumbi in the plan's accent: the playful one for the cover, the calm one for the sign-off. */
  rumbiCover: ArrayBuffer | Uint8Array;
  rumbiFront: ArrayBuffer | Uint8Array;
}

export interface PdfOptions {
  /** A box per set to tick off at the gym. */
  ticks?: boolean;
  /** Colours: the accent chosen in the app. */
  theme?: PdfTheme;
}

// ── Page and palette ─────────────────────────────────────────────────────

const W = 595.28;
const H = 841.89;
const M = 40;
const CW = W - 2 * M;
const FOOT = 52;
const BAND = 222;

const hex = (h: string): Color => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const mixHex = (a: string, b: string, t: number): Color => {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const m = (i: number) => (ch(a, i) * t + ch(b, i) * (1 - t)) / 255;
  return rgb(m(0), m(1), m(2));
};

/** The PDF in each of the app's accents (as in styles/tokens.css). */
export interface PdfTheme {
  /** Header band, left to right: always dark enough for white text. */
  bandFrom: string;
  bandTo: string;
  /** Text on the band. */
  bandText: string;
  /** Accent fill (badges, bars) and what reads on it. */
  accent: string;
  on: string;
  /** Accent text on white paper, and the deep shade for handwriting. */
  text: string;
  title: string;
  /** Neutral greys: ink, secondary, muted, faint. */
  greys: [string, string, string, string];
}

const ZINC: PdfTheme['greys'] = ['#18181b', '#3f3f46', '#71717a', '#a1a1aa'];

export const PDF_THEMES: Record<Accent, PdfTheme> = {
  violeta: { bandFrom: '#240c5a', bandTo: '#7c3aed', bandText: '#c4b5fd', accent: '#8b5cf6', on: '#ffffff', text: '#6a2ad6', title: '#3b1678', greys: ['#1b1530', '#4a4361', '#7b7393', '#a49dbb'] },
  rojo: { bandFrom: '#3a0a14', bandTo: '#c92a37', bandText: '#ffb3b9', accent: '#e53945', on: '#ffffff', text: '#b4202e', title: '#8f182b', greys: ZINC },
  naranja: { bandFrom: '#3a1404', bandTo: '#c2410c', bandText: '#ffc49e', accent: '#ff6a1a', on: '#160800', text: '#b23c00', title: '#8f2f0c', greys: ZINC },
  volt: { bandFrom: '#0b0d04', bandTo: '#3d5700', bandText: '#cdf65a', accent: '#c3f032', on: '#0a0d00', text: '#3f5c00', title: '#10120c', greys: ZINC },
  cian: { bandFrom: '#04222b', bandTo: '#0e7490', bandText: '#b5f3fd', accent: '#22d3ee', on: '#03161b', text: '#0a6b85', title: '#0b4f63', greys: ZINC },
  fucsia: { bandFrom: '#3a0620', bandTo: '#c0135f', bandText: '#ffb5d2', accent: '#f0287a', on: '#ffffff', text: '#b8125a', title: '#8a1048', greys: ZINC },
};

function paletteOf(t: PdfTheme) {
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
type Palette = ReturnType<typeof paletteOf>;

interface Fonts {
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
function clean(font: PDFFont, text: string): string {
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

const widthOf = (font: PDFFont, text: string, size: number, spacing = 0) => font.widthOfTextAtSize(text, size) + Math.max(0, [...text].length - 1) * spacing;

function wrap(font: PDFFont, text: string, size: number, max: number): string[] {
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
function fit(font: PDFFont, text: string, size: number, max: number): string {
  let t = clean(font, text);
  if (widthOf(font, t, size) <= max) return t;
  while (t.length > 1 && widthOf(font, `${t}…`, size) > max) t = t.slice(0, -1).trimEnd();
  return `${t}…`;
}

// ── Drawing ──────────────────────────────────────────────────────────────

class Canvas {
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
}

// ── Layout ───────────────────────────────────────────────────────────────

const NUM_X = 9;
const NAME_X = 28;

interface Columns {
  name: number;
  nameW: number;
  scheme: number;
  rest: number;
  ticks?: number;
}

const columns = (ticks: boolean): Columns =>
  ticks ? { name: NAME_X, nameW: 262, scheme: 302, rest: 388, ticks: 442 } : { name: NAME_X, nameW: 312, scheme: 352, rest: 448 };

interface RowLayout {
  name: string[];
  muscle?: string;
  note: string[];
  why: string[];
  h: number;
}

function rowLayout(c: Canvas, e: PrintExercise, col: Columns): RowLayout {
  const name = wrap(c.f.semibold, e.name, 10.5, col.nameW);
  const note = e.note ? wrap(c.f.italic, e.note, 8.5, col.nameW) : [];
  const why = e.why ? wrap(c.f.regular, e.why, 7.8, col.nameW) : [];
  let h = 9 + name.length * 13;
  if (e.muscle) h += 10.5;
  if (note.length) h += 1 + note.length * 10.8;
  if (why.length) h += 1 + why.length * 9.8;
  const tickRows = col.ticks ? Math.ceil(Math.min(e.sets, 10) / 5) : 0;
  h = Math.max(h, e.load ? 34 : 26, 6 + tickRows * 13);
  return { name, muscle: e.muscle, note, why, h: h + 6 };
}

function drawRow(c: Canvas, e: PrintExercise, l: RowLayout, top: number, col: Columns, inSuperset: boolean) {
  const x = M;
  const base = top + 8 + 9.5;
  // Number
  c.circle(x + NUM_X, base - 3.6, 8, c.k.tint2);
  c.text(String(e.n), x + NUM_X, base - 0.8, c.f.semibold, 7.5, c.k.text, { align: 'center' });
  // Left column
  let y = base;
  for (const ln of l.name) {
    c.text(ln, x + col.name, y, c.f.semibold, 10.5, c.k.ink);
    y += 13;
  }
  y -= 2;
  if (l.muscle) {
    c.text(l.muscle.toUpperCase(), x + col.name, y, c.f.semibold, 6.8, c.k.text, { spacing: 0.6 });
    y += 10.5;
  }
  if (l.note.length) {
    y += 1;
    for (const ln of l.note) {
      c.text(ln, x + col.name, y, c.f.italic, 8.5, c.k.ink2);
      y += 10.8;
    }
  }
  if (l.why.length) {
    y += 1;
    for (const ln of l.why) {
      c.text(ln, x + col.name, y, c.f.regular, 7.8, c.k.muted);
      y += 9.8;
    }
  }
  // Sets, load and rest
  const schemeW = col.rest - col.scheme - 8;
  c.text(fit(c.f.semibold, e.scheme, 10, schemeW), x + col.scheme, base, c.f.semibold, 10, c.k.ink);
  if (e.load) c.text(e.load, x + col.scheme, base + 12.5, c.f.regular, 8.5, c.k.muted);
  c.text(e.rest ?? '—', x + col.rest, base, c.f.regular, 9, e.rest ? c.k.ink2 : c.k.faint);
  // Boxes to tick
  if (col.ticks !== undefined) {
    const n = Math.min(e.sets, 10);
    for (let i = 0; i < n; i++) c.round(x + col.ticks + (i % 5) * 13.5, base - 8.5 + Math.floor(i / 5) * 13, 9.5, 9.5, 2.2, c.k.white, c.k.box, { width: 0.9 });
  }
  c.line(x + col.name, top + l.h, x + CW, top + l.h, c.k.rule, inSuperset ? 0.4 : 0.6);
}

function columnHeader(c: Canvas, top: number, col: Columns) {
  const y = top + 9;
  const opts = { spacing: 0.9 };
  c.text('EJERCICIO', M + col.name, y, c.f.semibold, 6.6, c.k.faint, opts);
  c.text('SERIES', M + col.scheme, y, c.f.semibold, 6.6, c.k.faint, opts);
  c.text('DESCANSO', M + col.rest, y, c.f.semibold, 6.6, c.k.faint, opts);
  if (col.ticks !== undefined) c.text('HECHO', M + col.ticks, y, c.f.semibold, 6.6, c.k.faint, opts);
  c.line(M, top + 15, M + CW, top + 15, c.k.rule, 0.8);
  return 17;
}

function routineHeader(c: Canvas, r: PrintRoutine, top: number, single: boolean): number {
  const meta = [r.days.length ? capital(daysText(r.days.map((d) => d.toLowerCase()))) : '', `${r.exercises.length} ${r.exercises.length === 1 ? 'ejercicio' : 'ejercicios'}`, `Unos ${r.minutes} min`]
    .filter(Boolean)
    .join('  ·  ');
  const nameW = CW - 64;
  const name = wrap(c.f.extrabold, r.name, 14, nameW).slice(0, 2);
  const h = 18 + name.length * 17 + 13 + (r.muscles.length ? 13 : 0) + 8;
  c.round(M, top, CW, h, 12, c.k.tint);
  // Letter badge
  c.circle(M + 28, top + 28, 15, c.k.accent);
  c.text(single ? '1' : r.letter, M + 28, top + 32.6, c.f.extrabold, 13, c.k.on, { align: 'center' });
  let y = top + 18 + 11;
  for (const ln of name) {
    c.text(ln, M + 54, y, c.f.extrabold, 14, c.k.ink);
    y += 17;
  }
  c.text(fit(c.f.regular, meta, 8.5, nameW), M + 54, y - 3, c.f.regular, 8.5, c.k.muted);
  if (r.muscles.length) c.text(fit(c.f.semibold, r.muscles.join('  ·  ').toUpperCase(), 7, nameW), M + 54, y + 10.5, c.f.semibold, 7, c.k.text, { spacing: 0.6 });
  return h;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ── Document ─────────────────────────────────────────────────────────────

export async function renderPlanPdf(plan: PrintablePlan, assets: PdfAssets, opts: PdfOptions = {}): Promise<{ bytes: Uint8Array; pages: number }> {
  const ticks = opts.ticks ?? true;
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
  const theme = opts.theme ?? PDF_THEMES.violeta;
  const c = new Canvas(doc, { regular, semibold, extrabold, italic, display, hand }, paletteOf(theme));
  const col = columns(ticks);

  doc.setTitle(plan.title);
  doc.setAuthor(plan.owner || 'RUMBO');
  doc.setSubject(plan.kind === 'plan' ? 'Plan de entrenamiento' : 'Rutina');
  doc.setCreator('RUMBO');
  doc.setProducer('RUMBO');
  doc.setLanguage('es-ES');

  // ── First page: the header band
  c.add();
  for (let i = 0; i < 160; i++) c.rect((W / 160) * i, 0, W / 160 + 0.6, BAND, mixHex(theme.bandTo, theme.bandFrom, i / 159));
  c.circle(W - 70, 36, 118, c.k.bandText, 0.1);
  c.circle(W * 0.46, -36, 84, c.k.bandText, 0.07);
  c.logo(M, 34, 20, c.k.white);
  c.text(plan.date, W - M, 48, regular, 8.5, c.k.bandText, { align: 'right' });

  c.label(plan.kicker, M, 92, c.k.bandText);
  const titleW = 284;
  let size = 28;
  let title = wrap(extrabold, plan.title, size, titleW);
  while (title.length > 2 && size > 19) {
    size -= 1;
    title = wrap(extrabold, plan.title, size, titleW);
  }
  title = title.slice(0, 3);
  let y = 92 + 12 + size;
  for (const ln of title) {
    c.text(ln, M, y, extrabold, size, c.k.white);
    y += size * 1.1;
  }
  if (plan.owner) c.text(`Para ${plan.owner}`, M, y + 1, semibold, 9.5, c.k.bandText);

  // Facts as chips along the bottom of the band.
  let fx = M;
  const fy = BAND - 38;
  for (const f of plan.facts) {
    const w = widthOf(semibold, clean(semibold, f), 8) + 20;
    if (fx + w > M + 372) break;
    c.round(fx, fy, w, 20, 10, c.k.white, undefined, { opacity: 0.16 });
    c.text(f, fx + 10, fy + 13.4, semibold, 8, c.k.white);
    fx += w + 6;
  }

  // Rumbi with a handwritten note.
  const rumbiW = 124;
  const rumbiX = W - M - rumbiW + 6;
  const rumbiH = (rumbiW * cover.height) / cover.width;
  c.image(cover, rumbiX, BAND - 16 - rumbiH, rumbiW);
  const bubble = plan.kind === 'plan' ? ['¡Vamos', 'a por ello!'] : ['¡Esta la', 'bordamos!'];
  const bw = Math.max(...bubble.map((b) => widthOf(hand, b, 15))) + 22;
  const bx = rumbiX - bw - 12;
  const by = BAND - 16 - rumbiH - 6;
  c.round(bx, by, bw, 44, 14, c.k.white);
  c.page.drawSvgPath('M 0 0 L 14 6 L 0 13 Z', { x: bx + bw - 2, y: H - (by + 16), color: c.k.white });
  c.text(bubble[0]!, bx + bw / 2, by + 19, hand, 15, c.k.title, { align: 'center' });
  c.text(bubble[1]!, bx + bw / 2, by + 35, hand, 15, c.k.title, { align: 'center' });

  y = BAND + 26;
  const bottom = H - FOOT;

  const newPage = () => {
    c.add();
    c.logo(M, 28, 12, c.k.text);
    c.text(fit(semibold, plan.title, 8.5, 300), W - M, 37, semibold, 8.5, c.k.muted, { align: 'right' });
    c.line(M, 50, W - M, 50, c.k.rule, 0.8);
    y = 68;
  };
  const room = (h: number) => {
    if (y + h > bottom) newPage();
  };

  // Summary
  if (plan.summary) {
    const lines = wrap(regular, plan.summary, 10.5, CW);
    for (const ln of lines) {
      c.text(ln, M, y, regular, 10.5, c.k.ink2);
      y += 15.5;
    }
    y += 2;
  }
  if (plan.basedOn) {
    c.text(`Hecho a partir de ${plan.basedOn}.`, M, y, italic, 8.5, c.k.muted);
    y += 12;
  }
  if (plan.summary || plan.basedOn) y += 14;

  // The week
  if (plan.week) {
    room(110);
    c.label('Tu semana', M, y, c.k.text, W - M);
    y += 14;
    const gap = 6;
    const cw = (CW - 6 * gap) / 7;
    const lines = Math.max(1, ...plan.week.map((d) => (d.routine ? Math.min(4, wrap(semibold, d.routine, 8, cw - 14).length) : 1)));
    const ch = 33 + lines * 10.5 + 8;
    plan.week.forEach((d, i) => {
      const x = M + i * (cw + gap);
      if (d.routine) {
        c.round(x, y, cw, ch, 10, c.k.tint2);
        c.text(d.short, x + 8, y + 16, semibold, 7.2, c.k.text, { spacing: 0.8 });
        c.circle(x + cw - 14, y + 13, 8.5, c.k.accent);
        c.text(d.letter ?? '', x + cw - 14, y + 16, extrabold, 8.5, c.k.on, { align: 'center' });
        wrap(semibold, d.routine, 8, cw - 14)
          .slice(0, 4)
          .forEach((ln, k) => c.text(ln, x + 8, y + 33 + k * 10.5, semibold, 8, c.k.ink));
      } else {
        c.round(x, y, cw, ch, 10, c.k.white, c.k.rule, { width: 1 });
        c.text(d.short, x + 8, y + 16, semibold, 7.2, c.k.faint, { spacing: 0.8 });
        c.text('Descanso', x + 8, y + 33, regular, 8, c.k.faint);
      }
    });
    y += ch + 28;
  } else if (plan.rotation) {
    room(80);
    c.label('Orden de las rutinas', M, y, c.k.text, W - M);
    y += 16;
    let x = M;
    plan.rotation.forEach((letter, i) => {
      const r = plan.routines.find((rt) => rt.letter === letter);
      c.circle(x + 11, y + 11, 11, c.k.accent);
      c.text(letter, x + 11, y + 14.5, extrabold, 10, c.k.on, { align: 'center' });
      const w = c.text(fit(semibold, r?.name ?? '', 9, 120), x + 28, y + 14.5, semibold, 9, c.k.ink);
      x += 28 + w + 12;
      if (i < plan.rotation!.length - 1) {
        c.text('->', x, y + 14.5, semibold, 9, c.k.faint);
        x += 22;
      }
    });
    c.text('Cada día que entrenes, toca la siguiente; después de la última, vuelta a empezar.', M, y + 38, italic, 8.5, c.k.muted);
    y += 66;
  }

  // Routines
  if (plan.kind === 'plan' && plan.routines.length) {
    room(160);
    c.label('Tus rutinas', M, y, c.k.text, W - M);
    y += 16;
  }
  const single = plan.kind === 'routine';
  for (const r of plan.routines) {
    const rows = r.exercises.map((e) => rowLayout(c, e, col));
    const why = r.why ? wrap(italic, r.why, 9, CW) : [];
    // A routine on its own already has its name on the cover: no card for it.
    const headH = single ? 0 : 18 + Math.min(2, wrap(extrabold, r.name, 14, CW - 64).length) * 17 + 13 + (r.muscles.length ? 13 : 0) + 8;
    const whyH = why.length ? 8 + why.length * 12.5 : 0;
    // The header never ends a page alone: it travels with the first exercise.
    room(headH + whyH + 12 + 17 + (rows[0]?.h ?? 0) + (r.exercises[0]?.superset ? 14 : 0));
    if (!single) y += routineHeader(c, r, y, single);
    else if (r.muscles.length) {
      c.text(r.muscles.join('  ·  ').toUpperCase(), M, y + 4, semibold, 7.5, c.k.text, { spacing: 0.7 });
      y += 8;
    }
    if (why.length) {
      y += 8;
      for (const ln of why) {
        y += 10;
        c.text(ln, M + 2, y, italic, 9, c.k.ink2);
        y += 2.5;
      }
    }
    y += 12;
    y += columnHeader(c, y, col);
    r.exercises.forEach((e, i) => {
      const l = rows[i]!;
      const startsGroup = !!e.superset && r.exercises[i - 1]?.superset !== e.superset;
      const tag = startsGroup ? 14 : 0;
      if (y + tag + l.h > bottom) {
        newPage();
        c.text(`${r.letter} · ${r.name} (sigue)`, M, y, semibold, 9, c.k.muted);
        y += 8;
        y += columnHeader(c, y, col);
      }
      if (startsGroup) {
        c.text('SUPERSERIE', M + col.name, y + 10, semibold, 6.6, c.k.text, { spacing: 1.2 });
        c.text('sin descanso entre ellos', M + col.name + 58, y + 10, italic, 7.5, c.k.muted);
        y += tag;
      }
      if (e.superset) c.rect(M - 7, y + 4, 2.4, l.h - 8, c.k.accent);
      drawRow(c, e, l, y, col, !!e.superset);
      y += l.h;
    });
    y += 26;
  }

  // Rumbi's sign-off
  const closeH = 104;
  room(closeH + 34);
  y += 4;
  c.round(M, y, CW, closeH, 16, c.k.tint2);
  const pw = 78;
  const ph = (pw * front.height) / front.width;
  c.image(front, M + 20, y + (closeH - ph) / 2, pw);
  const tx = M + 18 + pw + 20;
  c.text('¡Cada serie cuenta!', tx, y + 34, hand, 20, c.k.title);
  c.text('Nos vemos en el gym.', tx, y + 55, hand, 15, c.k.text);
  const tip = ticks
    ? 'Marca cada serie al terminarla. Si un día no llegas a todo, haz lo que puedas: también suma.'
    : 'Si un día no llegas a todo, haz lo que puedas: también suma.';
  wrap(regular, tip, 8.5, CW - (tx - M) - 18)
    .slice(0, 2)
    .forEach((ln, k) => c.text(ln, tx, y + 74 + k * 11.5, regular, 8.5, c.k.ink2));
  y += closeH + 16;
  wrap(regular, 'Ajusta las cargas a tu nivel y para si notas dolor (no agujetas). RUMBO organiza tu entrenamiento; no sustituye a un profesional sanitario.', 7.5, CW).forEach((ln) => {
    c.text(ln, M, y, regular, 7.5, c.k.faint);
    y += 10;
  });

  // Notes, with Rumbi's tip and a motto written by hand on the lines.
  const tipLines = wrap(hand, plan.tip, 14, CW - 8);
  // Label (18 + 8), the tip's heading and lines, one blank line and the motto. Ruled a little
  // tighter when that keeps them on the same page; a page of their own otherwise.
  const need = (line: number) => 28 + (tipLines.length + 3) * line;
  let LINE = 24;
  if (bottom - y < need(24)) {
    if (bottom - y >= need(21)) LINE = 21;
    else newPage();
  }
  y += 18;
  c.label('Notas', M, y, c.k.text, W - M);
  y += 8;
  const rules: number[] = [];
  while (y + LINE < bottom - 2) {
    y += LINE;
    rules.push(y);
    c.line(M, y, W - M, y, c.k.rule, 0.7);
  }
  c.text('Consejo de Rumbi:', M + 4, rules[0]! - 6, hand, 15, c.k.text);
  tipLines.forEach((ln, i) => c.text(ln, M + 4, rules[i + 1]! - 6, hand, 14, c.k.ink2));
  c.text(plan.motto, W / 2, rules[rules.length - 1]! - 6, hand, 19, c.k.title, { align: 'center' });

  // Footer on every page
  c.pages.forEach((p, i) => {
    c.page = p;
    c.line(M, H - 34, W - M, H - 34, c.k.rule, 0.6);
    c.logo(M, H - 26.5, 8, c.k.faint, false);
    c.text(fit(regular, `RUMBO  ·  ${plan.title}`, 7.5, 360), M + 16, H - 20, regular, 7.5, c.k.faint);
    c.text(`Página ${i + 1} de ${c.pages.length}`, W - M, H - 20, regular, 7.5, c.k.faint, { align: 'right' });
  });

  return { bytes: await doc.save(), pages: c.pages.length };
}
