import type { Accent } from '@/app/theme';
import { fitsKrophed } from '@/brand/krophed';
import { RUNNER_VIEWBOX, WORDMARK_TEXT_VIEWBOX, runnerPaths, wordmarkPaths } from '@/brand/logoPaths';
import { recapLine, type Recap } from '@/domain/recap';
import { formatInt, formatNumber } from '@/domain/units';
import { PDF_THEMES } from '../pdf/themes';

/**
 * The recap as a 1080 × 1920 story to share (Instagram, WhatsApp): the
 * accent's colours, the logo, the big numbers counting up and Rumbi hopping
 * in with a handwritten line. Every frame is a function of time, so the
 * same drawing gives the still image (the last frame) and the video
 * (recorded from the canvas while it plays). Made on the device; nothing is
 * uploaded.
 */

export const STORY_W = 1080;
export const STORY_H = 1920;

const RUMBI = import.meta.glob('../../assets/pdf/rumbi-cover-*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const rumbiUrl = (accent: Accent) => RUMBI[`../../assets/pdf/rumbi-cover-${accent}.png`] ?? RUMBI['../../assets/pdf/rumbi-cover-violeta.png']!;

const SANS = '"Inter Variable", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la imagen de Rumbi.'));
    img.src = src;
  });
}

async function fontsReady() {
  if (!document.fonts) return;
  await Promise.allSettled([document.fonts.load('120px Krophed'), document.fonts.load('64px "212 Baby Girl"'), document.fonts.load(`800 120px ${SANS}`), document.fonts.load(`600 40px ${SANS}`)]);
}

function logo(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, color: string) {
  const [rx, ry, , rh] = RUNNER_VIEWBOX.split(' ').map(Number) as [number, number, number, number];
  const s = h / rh;
  ctx.save();
  ctx.fillStyle = color;
  ctx.translate(x - rx * s, y - ry * s);
  ctx.scale(s, s);
  for (const d of [...runnerPaths.speedLines, runnerPaths.leg, runnerPaths.body, runnerPaths.head]) ctx.fill(new Path2D(d), 'evenodd');
  ctx.restore();
  const [wx, wy, , wh] = WORDMARK_TEXT_VIEWBOX.split(' ').map(Number) as [number, number, number, number];
  const wordH = h * 0.56;
  const ws = wordH / wh;
  ctx.save();
  ctx.fillStyle = color;
  ctx.translate(x + 2040 * s + h * 0.32 - wx * ws, y + (h - wordH) / 2 - wy * ws);
  ctx.scale(ws, ws);
  for (const d of wordmarkPaths.letters) ctx.fill(new Path2D(d), 'evenodd');
  ctx.restore();
}

function spaced(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, spacing: number) {
  let cx = x;
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ── Timeline ────────────────────────────────────────────────────────────

/** Length of the video, seconds. */
export const STORY_SECONDS = 8.5;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
/** Progress of a step that starts at `start` and lasts `dur`. */
const step = (t: number, start: number, dur: number) => clamp01((t - start) / dur);
const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
/** A small overshoot, for things that pop in. */
const easeBack = (x: number) => {
  const c = 1.6;
  return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2);
};

const hoursOf = (sec: number) => sec / 3600;
const fmtHours = (h: number) => (h >= 10 ? formatInt(Math.round(h)) : formatNumber(Math.round(h * 10) / 10, 1));
const fmtTonnes = (kg: number) => (kg >= 10_000 ? formatNumber(Math.round(kg / 100) / 10, 1) : formatNumber(Math.round(kg / 10) / 100, 2));

export interface StoryAssets {
  rumbi: HTMLImageElement;
}

export async function storyAssets(accent: Accent): Promise<StoryAssets> {
  const [rumbi] = await Promise.all([loadImage(rumbiUrl(accent)), fontsReady()]);
  return { rumbi };
}

/** One frame of the story at `time` seconds (STORY_SECONDS or more: the finished still). */
export function drawStoryFrame(ctx: CanvasRenderingContext2D, r: Recap, accent: Accent, a: StoryAssets, time: number, still = false): void {
  const t = PDF_THEMES[accent] ?? PDF_THEMES.violeta;
  const M = 90;
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.globalAlpha = 1;

  // Background, with two soft circles drifting.
  const bg = ctx.createLinearGradient(0, 0, STORY_W * 0.6, STORY_H);
  bg.addColorStop(0, t.bandFrom);
  bg.addColorStop(1, t.bandTo);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, STORY_W, STORY_H);
  const drift = still ? 0 : Math.sin(time * 0.8) * 24;
  const grow = easeOut(step(time, 0, 1.2));
  ctx.fillStyle = t.bandText;
  ctx.globalAlpha = 0.1 * grow;
  ctx.beginPath();
  ctx.arc(STORY_W - 60 + drift, 260, 360 * (0.7 + 0.3 * grow), 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 0.07 * grow;
  ctx.beginPath();
  ctx.arc(80 - drift, STORY_H - 260, 300 * (0.7 + 0.3 * grow), 0, Math.PI * 2);
  ctx.fill();

  // Logo
  const pLogo = easeOut(step(time, 0.1, 0.5));
  ctx.globalAlpha = pLogo;
  logo(ctx, M - 30 * (1 - pLogo), 110, 62, '#ffffff');

  // Kicker and title (the title is wiped in from the left)
  const pKick = easeOut(step(time, 0.4, 0.5));
  ctx.globalAlpha = pKick;
  ctx.fillStyle = t.bandText;
  ctx.font = '40px Krophed';
  spaced(ctx, r.period.kind === 'month' ? 'RESUMEN DEL MES' : 'RESUMEN', M, 290 + 30 * (1 - pKick), 8);
  const big = r.period.kind === 'month' ? r.period.short.toUpperCase() : r.period.short;
  let size = 150;
  const krophed = fitsKrophed(big);
  const titleFont = (s: number) => (krophed ? `${s}px Krophed` : `800 ${s}px ${SANS}`);
  ctx.font = titleFont(size);
  while (ctx.measureText(big).width > STORY_W - 2 * M && size > 70) ctx.font = titleFont((size -= 6));
  const pTitle = easeOut(step(time, 0.6, 0.7));
  let y = 290 + size + 6;
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, y - size - 20, M + (STORY_W - M) * pTitle, size + 60);
  ctx.clip();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(big, M, y + 24 * (1 - pTitle));
  ctx.restore();
  if (r.period.kind === 'month') {
    ctx.globalAlpha = easeOut(step(time, 1.0, 0.4));
    ctx.font = `600 56px ${SANS}`;
    ctx.fillStyle = t.bandText;
    ctx.fillText(r.period.title.slice(-4), M, y + 74);
    y += 74;
  }

  // The four big numbers: each tile pops in and its number counts up.
  y += 70;
  const h = hoursOf(r.totalSec);
  const stats: { value: number; show: (v: number) => string; label: string }[] = [
    { value: r.sessions, show: (v) => formatInt(Math.round(v)), label: r.sessions === 1 ? 'sesión' : 'sesiones' },
    { value: h, show: fmtHours, label: fmtHours(h) === '1' ? 'hora entrenando' : 'horas entrenando' },
    { value: r.volumeKg, show: fmtTonnes, label: 'toneladas movidas' },
    { value: r.records.length, show: (v) => formatInt(Math.round(v)), label: r.records.length === 1 ? 'récord' : 'récords' },
  ];
  const cellW = (STORY_W - 2 * M - 30) / 2;
  const cellH = 220;
  stats.forEach((st, i) => {
    const start = 1.4 + i * 0.25;
    const p = step(time, start, 0.5);
    if (p <= 0) return;
    const count = easeOut(step(time, start + 0.1, 1.1));
    const x = M + (i % 2) * (cellW + 30);
    const top = y + Math.floor(i / 2) * (cellH + 30);
    const scale = 0.85 + 0.15 * easeBack(p);
    ctx.save();
    ctx.globalAlpha = clamp01(p * 1.6);
    ctx.translate(x + cellW / 2, top + cellH / 2);
    ctx.scale(scale, scale);
    ctx.translate(-(x + cellW / 2), -(top + cellH / 2));
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRect(ctx, x, top, cellW, cellH, 44);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 104px ${SANS}`;
    ctx.fillText(st.show(st.value * count), x + 44, top + 124);
    ctx.fillStyle = t.bandText;
    ctx.font = `600 38px ${SANS}`;
    ctx.fillText(st.label, x + 44, top + 182);
    ctx.restore();
  });
  y += 2 * cellH + 30 + 90;

  // Rumbi sits at the bottom; the highlights stop above it.
  const rw = 330;
  const rh = (rw * a.rumbi.height) / a.rumbi.width;
  const ry = STORY_H - 160 - rh;

  // Highlights slide in from the left.
  const lines: [string, string][] = [];
  if (r.topExercises[0]) lines.push(['Tu ejercicio estrella', `${r.topExercises[0].name} · ${r.topExercises[0].sets} series`]);
  if (r.topMuscles.length) lines.push(['Lo que más trabajaste', r.topMuscles.map((m) => m.label).join(' · ')]);
  if (r.records[0]) lines.push(['Mejor récord', `${r.records[0].name} · ${formatNumber(r.records[0].kg, r.records[0].kg % 1 ? 1 : 0)} kg × ${r.records[0].reps}`]);
  if (r.weight) lines.push(['Peso', `${r.weight.change > 0 ? '+' : r.weight.change < 0 ? '−' : ''}${formatNumber(Math.abs(r.weight.change), 1)} kg en el periodo`]);
  lines.forEach(([label, value], i) => {
    if (y + 64 > ry - 30) return;
    const p = easeOut(step(time, 3.0 + i * 0.35, 0.55));
    const dx = -60 * (1 - p);
    ctx.globalAlpha = p;
    ctx.fillStyle = t.bandText;
    ctx.font = `600 36px ${SANS}`;
    ctx.fillText(label.toUpperCase(), M + dx, y);
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 50px ${SANS}`;
    let v = value;
    while (ctx.measureText(v).width > STORY_W - 2 * M && v.length > 4) v = `${v.slice(0, -2).trimEnd()}…`;
    ctx.fillText(v, M + dx, y + 64);
    y += 150;
  });

  // Rumbi hops in from below, then bobs; the bubble pops and the line is written.
  const pIn = step(time, 4.0, 0.75);
  if (pIn > 0) {
    const rx = STORY_W - M - rw + 20;
    const bob = still ? 0 : Math.sin(Math.max(0, time - 4.75) * 3.2) * 10 * clamp01((time - 4.75) * 2);
    const ryNow = ry + (1 - easeBack(pIn)) * 520 + bob;
    ctx.globalAlpha = 1;
    ctx.drawImage(a.rumbi, rx, ryNow, rw, rh);

    const pBubble = step(time, 4.6, 0.4);
    if (pBubble > 0) {
      const line = recapLine(r);
      ctx.font = '62px "212 Baby Girl"';
      const maxW = rx - M - 70;
      const rows: string[] = [];
      let cur = '';
      for (const w of line.split(' ')) {
        const next = cur ? `${cur} ${w}` : w;
        if (ctx.measureText(next).width > maxW && cur) {
          rows.push(cur);
          cur = w;
        } else cur = next;
      }
      if (cur) rows.push(cur);
      const bw = Math.min(maxW, Math.max(...rows.map((row) => ctx.measureText(row).width))) + 80;
      const bh = rows.length * 74 + 60;
      const bx = rx - bw - 20;
      const by = ry + 30;
      const sc = 0.6 + 0.4 * easeBack(pBubble);
      ctx.save();
      ctx.globalAlpha = clamp01(pBubble * 2);
      ctx.translate(bx + bw, by + 80);
      ctx.scale(sc, sc);
      ctx.translate(-(bx + bw), -(by + 80));
      ctx.fillStyle = '#ffffff';
      roundRect(ctx, bx, by, bw, bh, 44);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(bx + bw - 6, by + 50);
      ctx.lineTo(bx + bw + 40, by + 80);
      ctx.lineTo(bx + bw - 6, by + 110);
      ctx.closePath();
      ctx.fill();
      // Written letter by letter.
      const total = rows.reduce((n, row) => n + row.length, 0);
      let shown = Math.round(total * step(time, 5.0, 1.2));
      ctx.fillStyle = t.title;
      rows.forEach((row, i) => {
        const part = row.slice(0, Math.max(0, shown));
        shown -= row.length;
        if (part) ctx.fillText(part, bx + 40, by + 84 + i * 74);
      });
      ctx.restore();
    }
  }

  // Footer
  ctx.globalAlpha = easeOut(step(time, 5.6, 0.6));
  ctx.fillStyle = t.bandText;
  ctx.font = `600 34px ${SANS}`;
  ctx.fillText('Hecho con RUMBO · tu ritmo, tu rumbo', M, STORY_H - 90);
  ctx.restore();
}

/** The finished still, as drawn at the end of the video. */
export async function drawStory(canvas: HTMLCanvasElement, r: Recap, accent: Accent): Promise<void> {
  canvas.width = STORY_W;
  canvas.height = STORY_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Este navegador no puede crear la imagen.');
  drawStoryFrame(ctx, r, accent, await storyAssets(accent), STORY_SECONDS, true);
}

export function storyBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo crear la imagen.'))), 'image/png'));
}

// ── Video ───────────────────────────────────────────────────────────────

/** The best video format this browser can record: MP4 first (what Instagram and WhatsApp take), WebM otherwise. */
export function videoFormat(): { mime: string; ext: 'mp4' | 'webm' } | null {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined' || !('captureStream' in HTMLCanvasElement.prototype)) return null;
  for (const mime of ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']) {
    if (MediaRecorder.isTypeSupported(mime)) return { mime, ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm' };
  }
  return null;
}

/**
 * Plays the story on the canvas and records it. The canvas should be on
 * screen (browsers slow down hidden ones), so the person watches it being
 * made. `onProgress` gets 0–1.
 */
export async function recordStory(canvas: HTMLCanvasElement, r: Recap, accent: Accent, onProgress?: (p: number) => void): Promise<{ blob: Blob; ext: 'mp4' | 'webm' }> {
  const format = videoFormat();
  if (!format) throw new Error('Este navegador no puede grabar vídeo. Comparte la imagen.');
  canvas.width = STORY_W;
  canvas.height = STORY_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Este navegador no puede crear el vídeo.');
  const assets = await storyAssets(accent);
  drawStoryFrame(ctx, r, accent, assets, 0);
  const stream = canvas.captureStream(30);
  const recorder = new MediaRecorder(stream, { mimeType: format.mime, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  const stopped = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
  recorder.start(500);
  await new Promise<void>((resolve) => {
    const start = performance.now();
    const frame = (now: number) => {
      const time = (now - start) / 1000;
      drawStoryFrame(ctx, r, accent, assets, Math.min(time, STORY_SECONDS));
      onProgress?.(Math.min(1, time / STORY_SECONDS));
      if (time < STORY_SECONDS) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
  recorder.stop();
  stream.getTracks().forEach((tr) => tr.stop());
  await stopped;
  return { blob: new Blob(chunks, { type: format.mime.split(';')[0] }), ext: format.ext };
}
