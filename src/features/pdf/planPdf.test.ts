import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import extrabold from '@/assets/fonts/pdf/inter-extrabold.woff?inline';
import italic from '@/assets/fonts/pdf/inter-italic.woff?inline';
import regular from '@/assets/fonts/pdf/inter-regular.woff?inline';
import semibold from '@/assets/fonts/pdf/inter-semibold.woff?inline';
import hand from '@/assets/fonts/pdf/baby-girl.woff?inline';
import display from '@/assets/fonts/pdf/krophed.woff?inline';
import cover from '@/assets/pdf/rumbi-cover-volt.png?inline';
import front from '@/assets/pdf/rumbi-front-volt.png?inline';
import { printableFromProposal, printableRoutine } from '@/domain/plan/printable';
import { buildPlan } from '@/domain/plan/generator';
import { ALL_KIT } from '@/domain/plan/equipment';
import { findCatalogExercise } from '@/domain/training/catalog';
import type { Exercise } from '@/domain/types';
import { PDF_THEMES, renderPlanPdf } from './planPdf';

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

describe('plan PDF', () => {
  it('draws a real, multi-page A4 PDF in the chosen accent', async () => {
    const proposal = buildPlan({
      goal: 'muscle',
      experience: 'regular',
      daysPerWeek: 4,
      preferredDays: [0, 1, 3, 4],
      sessionMin: 60,
      place: 'gym',
      equipment: [...ALL_KIT],
      focus: [],
      limitations: '',
      likes: '',
      dislikes: '',
      notes: '',
      updatedAt: 0,
    });
    // Text the fonts can't draw (emoji) must not break the PDF.
    proposal.routines[0]!.exercises[0]!.note = 'Aprieta fuerte 💪 → y respira';
    const plan = printableFromProposal(proposal, (id) => findCatalogExercise(id) as unknown as Exercise, { today: '2026-11-29', owner: 'Alex' });
    const { bytes: pdf, pages } = await renderPlanPdf(plan, assets, { theme: PDF_THEMES.volt });
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe('%PDF-');
    expect(pages).toBeGreaterThan(1);
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(pages);
    expect(doc.getTitle()).toBe(plan.title);
    const { width, height } = doc.getPage(0).getSize();
    expect(Math.round(width)).toBe(595);
    expect(Math.round(height)).toBe(842);
  }, 30_000);

  it('fits a short routine on one sheet', async () => {
    const plan = printableRoutine(
      { id: 1, name: 'Pierna', muscleGroups: ['quads'], createdAt: 0, updatedAt: 0, exercises: [{ exerciseId: 'squat', sets: 5, reps: 5, restSec: 180 }, { exerciseId: 'leg-curl', sets: 3, reps: 12, restSec: 60 }] },
      (id) => findCatalogExercise(id) as unknown as Exercise,
      { today: '2026-11-29', days: ['Martes', 'Viernes'] },
    );
    const { pages } = await renderPlanPdf(plan, assets, { ticks: false });
    expect(pages).toBe(1);
  }, 30_000);
});
