import { daysText, type PrintablePlan, type PrintExercise, type PrintRoutine } from '@/domain/plan/printable';
import { Canvas, capital, coverBand, CW, fit, FOOT, footers, H, M, runningHeader, startDoc, W, wrap, type PdfAssets } from './kit';
import { PDF_THEMES, type PdfTheme } from './themes';

export { PDF_THEMES, type PdfAssets, type PdfTheme };

/**
 * Draws a plan as an A4 PDF in RUMBO's identity: the header in the app's accent with the
 * logo and Rumbi, the week, each routine with numbered exercises, sets,
 * loads, rests, cues and boxes to tick at the gym, and Rumbi's sign-off.
 * Everything is drawn on the device; nothing is sent anywhere.
 */


export interface PdfOptions {
  /** A box per set to tick off at the gym. */
  ticks?: boolean;
  /** Colours: the accent chosen in the app. */
  theme?: PdfTheme;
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


// ── Document ─────────────────────────────────────────────────────────────

export async function renderPlanPdf(plan: PrintablePlan, assets: PdfAssets, opts: PdfOptions = {}): Promise<{ bytes: Uint8Array; pages: number }> {
  const ticks = opts.ticks ?? true;
  const theme = opts.theme ?? PDF_THEMES.violeta;
  const { c, cover, front } = await startDoc(assets, theme, { title: plan.title, author: plan.owner, subject: plan.kind === 'plan' ? 'Plan de entrenamiento' : 'Rutina' });
  const { regular, semibold, extrabold, italic, hand } = c.f;
  const col = columns(ticks);

  // ── First page: the header band
  let y = coverBand(c, theme, cover, {
    date: plan.date,
    kicker: plan.kicker,
    title: plan.title,
    owner: plan.owner,
    facts: plan.facts,
    bubble: plan.kind === 'plan' ? ['¡Vamos', 'a por ello!'] : ['¡Esta la', 'bordamos!'],
  });
  const bottom = H - FOOT;

  const newPage = () => {
    y = runningHeader(c, plan.title);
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

  footers(c, plan.title);

  return { bytes: await c.save(), pages: c.pages.length };
}
