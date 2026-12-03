import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import extrabold from '@/assets/fonts/pdf/inter-extrabold.woff?inline';
import italic from '@/assets/fonts/pdf/inter-italic.woff?inline';
import regular from '@/assets/fonts/pdf/inter-regular.woff?inline';
import semibold from '@/assets/fonts/pdf/inter-semibold.woff?inline';
import hand from '@/assets/fonts/pdf/baby-girl.woff?inline';
import display from '@/assets/fonts/pdf/krophed.woff?inline';
import cover from '@/assets/pdf/rumbi-cover-fucsia.png?inline';
import front from '@/assets/pdf/rumbi-front-fucsia.png?inline';
import { PHOTO_MOTTOS, PHOTO_POSES, photoSessions, printablePhotos } from '@/domain/photos';
import type { ProgressPhoto } from '@/domain/types';
import { PDF_THEMES } from './themes';
import { renderPhotosPdf } from './photosPdf';

const bytes = (dataUrl: string) => Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0));
const assets = {
  regular: bytes(regular),
  semibold: bytes(semibold),
  extrabold: bytes(extrabold),
  italic: bytes(italic),
  display: bytes(display),
  hand: bytes(hand),
  rumbiCover: bytes(cover),
  rumbiFront: bytes(front),
};
// A small real JPEG (30×40): the photos are embedded as they are.
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAoAB4DASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwC9RRRXKdoUUUUAFFFFABRRRQAUUUUAFFFFAH//2Q==';

function shoot(dates: string[]) {
  const photos: ProgressPhoto[] = [];
  let id = 1;
  for (const date of dates) for (const pose of PHOTO_POSES) photos.push({ id: id++, date, pose, image: JPEG, createdAt: id });
  const full = new Map(photos.map((p) => [p.id!, bytes(p.image)]));
  return { sessions: photoSessions(photos), full };
}

describe('evolution PDF', () => {
  it('draws every session with the before and after, in A4', async () => {
    const weekly = Array.from({ length: 9 }, (_, i) => `2026-${i < 4 ? '10' : '11'}-${String((i % 4) * 7 + 3).padStart(2, '0')}`);
    const { sessions, full } = shoot(weekly);
    const data = printablePhotos(sessions, { weights: [], units: 'metric', owner: 'Alex', today: '2026-12-01' });
    const { bytes: pdf, pages } = await renderPhotosPdf(data, { full }, assets, { theme: PDF_THEMES.fucsia });
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
    // Cover with the big before and after, the four poses, and 9 sessions in rows of 4 photos.
    expect(pages).toBeGreaterThanOrEqual(4);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(pages);
    expect(doc.getTitle()).toBe('Tu evolución');
    expect(doc.getSubject()).toBe('Fotos de progreso');
    const { width, height } = doc.getPage(0).getSize();
    expect([Math.round(width), Math.round(height)]).toEqual([595, 842]);
  }, 30_000);

  it('a first session fits on one page, as the starting point', async () => {
    const { sessions, full } = shoot(['2026-12-01']);
    const data = printablePhotos(sessions, { weights: [], units: 'metric', today: '2026-12-01' });
    expect(data.pairs).toHaveLength(0);
    const { pages } = await renderPhotosPdf(data, { full }, assets);
    expect(pages).toBe(1);
  }, 30_000);

  it("Rumbi's handwriting can write every motto and his notes", async () => {
    const doc = await PDFDocument.create();
    const fontkit = (await import('@pdf-lib/fontkit')).default;
    doc.registerFontkit(fontkit);
    const font = await doc.embedFont(assets.hand);
    const set = new Set(font.getCharacterSet());
    for (const t of [...PHOTO_MOTTOS, '¡Mira cuánto', 'has avanzado!', '¡Aquí empieza', 'tu rumbo!', '¡Sigue así!', '¡Buen comienzo!', 'Te espero en la próxima foto.', '¿Cómo te ves y cómo te sientes?'])
      for (const ch of t) expect(set.has(ch.codePointAt(0)!), `«${ch}» in «${t}»`).toBe(true);
  });
});
