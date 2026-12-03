import { describe, expect, it } from 'vitest';
import { agoText, photoSessions, printablePhotos, spanText, weightNear } from './photos';
import type { ProgressPhoto, WeightEntry } from './types';

const photo = (id: number, date: string, pose: ProgressPhoto['pose'], createdAt = id): ProgressPhoto => ({ id, date, pose, image: `data:image/jpeg;base64,${id}`, createdAt });
const weight = (date: string, kg: number): WeightEntry => ({ date, kg, createdAt: 0, updatedAt: 0 });

describe('progress photo sessions', () => {
  it('groups by date, oldest first, keeping the latest photo of a pose taken twice that day', () => {
    const s = photoSessions([photo(1, '2026-11-20', 'front'), photo(2, '2026-11-06', 'front'), photo(3, '2026-11-20', 'front', 99), photo(4, '2026-11-20', 'back')]);
    expect(s.map((x) => x.date)).toEqual(['2026-11-06', '2026-11-20']);
    expect(s[1]!.photos.front!.id).toBe(3);
    expect(s[1]!.photos.back!.id).toBe(4);
  });

  it('uses the weight of the day or of the 7 days before, never a later one', () => {
    const w = [weight('2026-11-01', 80), weight('2026-11-10', 79), weight('2026-11-25', 77)];
    expect(weightNear(w, '2026-11-10')).toBe(79);
    expect(weightNear(w, '2026-11-16')).toBe(79);
    expect(weightNear(w, '2026-11-18')).toBeUndefined();
    expect(weightNear(w, '2026-10-30')).toBeUndefined();
  });

  it('says how long ago in calendar weeks and months', () => {
    const today = '2026-12-02'; // a Wednesday
    expect(agoText(today, today)).toBe('Hoy');
    expect(agoText('2026-11-30', today)).toBe('Esta semana');
    expect(agoText('2026-11-29', today)).toBe('La semana pasada');
    expect(agoText('2026-11-18', today)).toBe('Hace 2 semanas');
    expect(agoText('2026-08-02', today)).toBe('Hace 4 meses');
    expect(agoText('2025-11-02', today)).toBe('Hace un año');
    expect(spanText(10)).toBe('10 días');
    expect(spanText(28)).toBe('4 semanas');
    expect(spanText(92)).toBe('3 meses');
  });

  it('prepares the PDF: before and after per pose, weights only where logged', () => {
    const sessions = photoSessions([
      photo(1, '2026-11-04', 'front'),
      photo(2, '2026-11-04', 'side'),
      photo(3, '2026-11-18', 'front'),
      photo(4, '2026-12-02', 'front'),
      photo(5, '2026-12-02', 'back'),
    ]);
    const p = printablePhotos(sessions, { weights: [weight('2026-11-03', 74.1), weight('2026-12-01', 71.7)], units: 'metric', owner: ' Alex ', today: '2026-12-02' });
    expect(p.owner).toBe('Alex');
    expect(p.poses).toEqual(['front', 'side', 'back']);
    expect(p.pairs).toHaveLength(1);
    expect(p.pairs[0]).toMatchObject({ pose: 'front', days: 28 });
    expect(p.pairs[0]!.before.date).toBe('2026-11-04');
    expect(p.pairs[0]!.after.date).toBe('2026-12-02');
    expect(p.sessions.map((s) => s.day)).toEqual([0, 14, 28]);
    expect(p.sessions.map((s) => s.weight)).toEqual(['74,1 kg', undefined, '71,7 kg']);
    expect(p.sessions[1]!.ago).toBe('Hace 2 semanas');
    expect(p.facts).toEqual(['3 sesiones', '5 fotos', '4 semanas', '74,1 → 71,7 kg']);
    expect(p.motto.length).toBeGreaterThan(10);
  });
});
