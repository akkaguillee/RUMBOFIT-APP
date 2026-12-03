import type { PDFDocument, PDFImage } from 'pdf-lib';
import { POSE_LABEL, type PrintablePhotos, type PrintPhotoSession } from '@/domain/photos';
import type { ProgressPhoto } from '@/domain/types';
import { coverBand, CW, fit, FOOT, footers, H, M, mixHex, runningHeader, sparkle, startDoc, W, widthOf, wrap, type PdfAssets } from './kit';
import { PDF_THEMES, type PdfTheme } from './themes';

/**
 * The evolution PDF: progress photos as an A4 PDF in RUMBO's identity. The
 * cover band with its lights and Rumbi, a large before and after, the four
 * poses side by side, every session in a timeline (date, how long ago, the
 * weight logged then), Rumbi's sign-off and a motto. Drawn on the device:
 * the photos are not sent anywhere.
 */

type Bytes = ArrayBuffer | Uint8Array;

export interface PhotoImages {
  /** The photo as saved (JPEG), for the large before and after. */
  full: ReadonlyMap<number, Bytes>;
  /** A lighter copy for the small ones in the timeline (the full one when missing). */
  thumb?: ReadonlyMap<number, Bytes>;
}

const isPng = (b: Bytes) => {
  const u = b instanceof Uint8Array ? b : new Uint8Array(b);
  return u[0] === 0x89 && u[1] === 0x50 && u[2] === 0x4e && u[3] === 0x47;
};

async function embedAll(doc: PDFDocument, map: ReadonlyMap<number, Bytes> | undefined, ids: number[]) {
  const out = new Map<number, PDFImage>();
  if (!map) return out;
  await Promise.all(
    ids.map(async (id) => {
      const b = map.get(id);
      if (!b) return;
      out.set(id, await (isPng(b) ? doc.embedPng(b) : doc.embedJpg(b)));
    }),
  );
  return out;
}

export async function renderPhotosPdf(data: PrintablePhotos, images: PhotoImages, assets: PdfAssets, opts: { theme?: PdfTheme } = {}): Promise<{ bytes: Uint8Array; pages: number }> {
  const theme = opts.theme ?? PDF_THEMES.violeta;
  const { doc, c, cover, front } = await startDoc(assets, theme, { title: data.title, author: data.owner, subject: 'Fotos de progreso' });
  const { regular, semibold, extrabold, hand } = c.f;
  const bottom = H - FOOT;

  // Photos used large (before and after) are embedded as saved; the rest as light copies.
  const large = new Set<number>();
  for (const p of data.pairs) for (const s of [p.before, p.after]) if (s.photos[p.pose]?.id !== undefined) large.add(s.photos[p.pose]!.id!);
  const all = data.sessions.flatMap((s) => Object.values(s.photos).flatMap((p) => (p?.id === undefined ? [] : [p.id])));
  const [big, small] = await Promise.all([embedAll(doc, images.full, [...large]), embedAll(doc, images.thumb ?? images.full, all.filter((id) => !large.has(id)))]);
  const imageOf = (p: ProgressPhoto | undefined, wantLarge: boolean) => (p?.id === undefined ? undefined : ((wantLarge ? big.get(p.id) : small.get(p.id)) ?? big.get(p.id) ?? small.get(p.id)));

  /** A photo with rounded corners and a soft shadow; an empty frame when there is none. */
  const shot = (p: ProgressPhoto | undefined, x: number, y: number, w: number, h: number, r: number, wantLarge = false) => {
    const img = imageOf(p, wantLarge);
    if (!img) {
      c.round(x, y, w, h, r, c.k.tint, c.k.rule, { width: 0.8 });
      c.text('Sin foto', x + w / 2, y + h / 2 + 3, regular, 8, c.k.faint, { align: 'center' });
      return;
    }
    c.round(x + 1, y + 3, w - 2, h, r, c.k.ink, undefined, { opacity: 0.07 });
    c.cover(img, x, y, w, h, r);
  };
  /** A small label on a photo: «ANTES», «DESPUÉS». */
  const tag = (t: string, x: number, y: number, size = 7) => {
    const w = widthOf(semibold, t, size, 0.9) + 14;
    c.round(x, y, w, size + 9, (size + 9) / 2, c.k.white, undefined, { opacity: 0.92 });
    c.text(t, x + 7, y + size + 3.3, semibold, size, c.k.text, { spacing: 0.9 });
  };
  const subline = (s: PrintPhotoSession) => [s.ago, s.weight].filter(Boolean).join('  ·  ');

  // ── First page: the band, then the before and after.
  const many = data.sessions.length > 1;
  let y = coverBand(c, theme, cover, {
    date: data.date,
    kicker: 'Fotos de progreso',
    title: data.title,
    owner: data.owner,
    facts: data.facts,
    bubble: data.pairs.length ? ['¡Mira cuánto', 'has avanzado!'] : ['¡Aquí empieza', 'tu rumbo!'],
    lights: true,
  });

  const hero = data.pairs.find((p) => p.pose === 'front') ?? data.pairs[0];
  if (hero) {
    c.label(`Antes y después · ${POSE_LABEL[hero.pose]}`, M, y, c.k.text, W - M);
    y += 14;
    const gap = 16;
    const pw = (CW - gap) / 2;
    const ph = (pw * 4) / 3;
    const sides = [
      [hero.before, M, 'ANTES'],
      [hero.after, M + pw + gap, 'DESPUÉS'],
    ] as const;
    for (const [s, x, t] of sides) {
      shot(s.photos[hero.pose], x, y, pw, ph, 14, true);
      tag(t, x + 10, y + 10, 7.5);
    }
    // How long between them, on a badge between the two.
    const cx = W / 2;
    const cy = y + ph / 2;
    c.circle(cx, cy, 28, c.k.white);
    c.circle(cx, cy, 24, c.k.accent);
    c.text(String(hero.days), cx, cy + 2.5, extrabold, hero.days >= 100 ? 13 : 16, c.k.on, { align: 'center' });
    c.text(hero.days === 1 ? 'DÍA' : 'DÍAS', cx, cy + 12, semibold, 5.8, c.k.on, { align: 'center', spacing: 0.7 });
    y += ph + 20;
    for (const [s, x] of sides) {
      c.text(fit(semibold, s.label, 10.5, pw), x + 2, y, semibold, 10.5, c.k.ink);
      c.text(fit(regular, subline(s), 8.5, pw), x + 2, y + 14, regular, 8.5, c.k.muted);
    }
    y += 30;
  } else {
    // One session (or no pose repeated yet): the starting point, and how to get the comparison.
    const s = data.sessions[0]!;
    c.label(`Tu punto de partida · ${s.short}`, M, y, c.k.text, W - M);
    y += 14;
    const n = Math.max(1, data.poses.length);
    const gap = 10;
    const pw = Math.min((CW - (n - 1) * gap) / n, 200);
    const ph = (pw * 4) / 3;
    const x0 = M + (CW - (n * pw + (n - 1) * gap)) / 2;
    data.poses.forEach((pose, i) => {
      const x = x0 + i * (pw + gap);
      shot(s.photos[pose], x, y, pw, ph, 12, true);
      c.text(POSE_LABEL[pose], x + pw / 2, y + ph + 15, semibold, 9, c.k.ink, { align: 'center' });
    });
    y += ph + 36;
    const lines = wrap(regular, 'Repite las fotos dentro de 2 a 4 semanas con la cámara de RUMBO, en el mismo sitio y con la misma luz: en este PDF verás tu antes y después, postura a postura.', 10, CW);
    for (const ln of lines) {
      c.text(ln, M, y, regular, 10, c.k.ink2);
      y += 14.5;
    }
    y += 4;
  }

  // The motto, on a band of light.
  const mh = 88;
  const my = y + 14;
  c.clipRound(M, my, CW, mh, 18);
  for (let i = 0; i < 80; i++) c.rect(M + (CW / 80) * i, my, CW / 80 + 0.6, mh, mixHex(theme.bandTo, theme.bandFrom, i / 79));
  c.glow(M + CW - 70, my + 18, 90, c.k.white, 0.04);
  c.circle(M + 30, my + mh + 26, 70, c.k.bandText, 0.1);
  c.unclip();
  for (const [x, yy, r, a] of [
    [M + 26, my + 24, 5, 0.8],
    [M + CW - 30, my + mh - 22, 6, 0.8],
    [M + CW - 58, my + 20, 3, 0.6],
    [M + 52, my + mh - 18, 3, 0.55],
  ] as const)
    sparkle(c, x, yy, r, c.k.white, a);
  c.text('TU FRASE DE HOY', W / 2, my + 27, semibold, 7, c.k.bandText, { align: 'center', spacing: 1.6 });
  let msize = 23;
  while (msize > 15 && widthOf(hand, data.motto, msize) > CW - 90) msize -= 1;
  c.text(data.motto, W / 2, my + 58, hand, msize, c.k.white, { align: 'center' });
  y = my + mh + 24;

  const room = (h: number) => {
    if (y + h > bottom) y = runningHeader(c, data.title);
  };

  if (many) {
    // ── The poses side by side: first and last photo of each.
    if (data.pairs.length >= 2) {
      y = runningHeader(c, data.title);
      c.label('Antes y después, postura a postura', M, y, c.k.text, W - M);
      y += 14;
      const gap = 14;
      const cardW = (CW - gap) / 2;
      const pad = 10;
      const pw = (cardW - 2 * pad - 8) / 2;
      const ph = (pw * 4) / 3;
      const cardH = 34 + ph + 38;
      data.pairs.forEach((p, i) => {
        const x = M + (i % 2) * (cardW + gap);
        const top = y + Math.floor(i / 2) * (cardH + gap);
        c.round(x, top, cardW, cardH, 16, c.k.tint);
        c.text(POSE_LABEL[p.pose], x + pad + 2, top + 22, extrabold, 12, c.k.ink);
        c.text(p.days === 1 ? '1 día' : `${p.days} días`, x + cardW - pad - 2, top + 22, semibold, 8.5, c.k.text, { align: 'right' });
        const sides = [
          [p.before, x + pad, 'ANTES'],
          [p.after, x + pad + pw + 8, 'DESPUÉS'],
        ] as const;
        for (const [s, sx, t] of sides) {
          shot(s.photos[p.pose], sx, top + 32, pw, ph, 10, true);
          tag(t, sx + 6, top + 38, 6);
          c.text(fit(semibold, s.short, 8.5, pw), sx + 1, top + 32 + ph + 15, semibold, 8.5, c.k.ink);
          c.text(fit(regular, s.weight ?? s.ago, 7.5, pw), sx + 1, top + 32 + ph + 27, regular, 7.5, c.k.muted);
        }
      });
      y += Math.ceil(data.pairs.length / 2) * (cardH + gap) + 14;
    }

    // ── Every session, oldest first: a column per pose, to follow each one down the page.
    const n = data.poses.length;
    const dateW = 96;
    const gap = 8;
    const pw = Math.min((CW - dateW - (n - 1) * gap) / n, 150);
    const ph = (pw * 4) / 3;
    const rowH = ph + 14;
    const lineX = M + dateW - 12;
    const columnHeads = () => {
      data.poses.forEach((pose, j) => {
        const x = M + dateW + j * (pw + gap);
        c.text(POSE_LABEL[pose].toUpperCase(), x + pw / 2, y + 8, semibold, 6.8, c.k.faint, { align: 'center', spacing: 1 });
      });
      y += 16;
    };
    room(30 + rowH);
    c.label('Sesión a sesión', M, y, c.k.text, W - M);
    y += 14;
    columnHeads();
    data.sessions.forEach((s, i) => {
      if (y + rowH > bottom) {
        y = runningHeader(c, data.title);
        c.text('Sesión a sesión (sigue)', M, y, semibold, 9, c.k.muted);
        y += 10;
        columnHeads();
      }
      // The timeline: a dot per session, joined by a line.
      if (i < data.sessions.length - 1) c.line(lineX, y + 12, lineX, y + rowH + 12, c.k.rule, 1.2);
      const latest = i === data.sessions.length - 1;
      c.circle(lineX, y + 12, latest ? 6.5 : 4.6, c.k.white);
      c.circle(lineX, y + 12, latest ? 4.6 : 2.8, c.k.accent);
      const tw = dateW - 22;
      c.text(fit(extrabold, s.short, 13, tw), M, y + 16, extrabold, 13, c.k.ink);
      c.text(fit(semibold, s.ago, 7.5, tw), M, y + 30, semibold, 7.5, c.k.text);
      c.text(s.day === 0 ? 'Inicio' : `Día ${s.day}`, M, y + 42, regular, 7.5, c.k.muted);
      if (s.weight) c.text(fit(regular, s.weight, 7.5, tw), M, y + 54, regular, 7.5, c.k.ink2);
      data.poses.forEach((pose, j) => shot(s.photos[pose], M + dateW + j * (pw + gap), y, pw, ph, 10));
      y += rowH;
    });
    y += 14;
  }

  // ── Rumbi's sign-off.
  const closeH = 104;
  room(closeH + 52);
  y += 4;
  c.round(M, y, CW, closeH, 16, c.k.tint2);
  c.glow(M + 58, y + closeH / 2, 56, c.k.white, 0.06);
  const fw = 78;
  const fh = (fw * front.height) / front.width;
  c.image(front, M + 20, y + (closeH - fh) / 2, fw);
  const tx = M + 18 + fw + 20;
  c.text(many ? '¡Sigue así!' : '¡Buen comienzo!', tx, y + 34, hand, 20, c.k.title);
  c.text('Te espero en la próxima foto.', tx, y + 55, hand, 15, c.k.text);
  wrap(regular, 'Hazte las fotos cada 2 a 4 semanas, a la misma hora, con la misma luz y la misma ropa. Con la silueta de la cámara saldrás siempre igual y la comparación será justa.', 8.5, CW - (tx - M) - 18)
    .slice(0, 2)
    .forEach((ln, k) => c.text(ln, tx, y + 74 + k * 11.5, regular, 8.5, c.k.ink2));
  y += closeH + 16;
  const weighed = data.sessions.some((s) => s.weight);
  wrap(
    regular,
    `Este PDF se ha creado en tu dispositivo: tus fotos no se han enviado a ningún sitio. Si lo compartes, tú decides con quién.${weighed ? ' El peso es el que registraste en RUMBO esos días (o la semana anterior).' : ''}`,
    7.5,
    CW,
  ).forEach((ln) => {
    c.text(ln, M, y, regular, 7.5, c.k.faint);
    y += 10;
  });

  // Notes on the rest of the page, as in the plan: for how it feels, which the photos don't show.
  const LINE = 24;
  if (bottom - y >= 40 + 4 * LINE) {
    y += 22;
    c.label('Notas', M, y, c.k.text, W - M);
    y += 8;
    const rules: number[] = [];
    while (y + LINE < bottom - 2) {
      y += LINE;
      rules.push(y);
      c.line(M, y, W - M, y, c.k.rule, 0.7);
    }
    c.text('¿Cómo te ves y cómo te sientes?', M + 4, rules[0]! - 6, hand, 15, c.k.text);
  }

  footers(c, data.title);
  return { bytes: await c.save(), pages: c.pages.length };
}
