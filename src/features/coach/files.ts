import { exportPlanFile } from '@/db/repos/plan';
import { planFileName, printablePlan, type PlanFile } from '@/domain/plan/share';
import type { PlanProposal } from '@/domain/plan/proposal';
import type { Exercise } from '@/domain/types';

/** Saving, sharing and printing plans. Nothing leaves the device unless the person shares it. */

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Shares the file where the system share sheet supports files; downloads it otherwise. */
export async function shareOrDownload(file: PlanFile): Promise<'shared' | 'downloaded'> {
  const name = planFileName(file.name);
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const shareFile = typeof File !== 'undefined' ? new File([blob], name, { type: 'application/json' }) : null;
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (shareFile && nav.share && nav.canShare?.({ files: [shareFile] })) {
    try {
      await nav.share({ files: [shareFile], title: file.name, text: 'Mi plan de entrenamiento de RUMBO' });
      return 'shared';
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'shared';
    }
  }
  download(name, blob);
  return 'downloaded';
}

export async function exportCurrentPlan(): Promise<'shared' | 'downloaded'> {
  return shareOrDownload(await exportPlanFile());
}

/** Prints a page through a hidden frame, so the app itself stays as it is (Save as PDF works too). */
export function printHtml(html: string): void {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc) {
    frame.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  const go = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => frame.remove(), 60_000);
  };
  if (doc.readyState === 'complete') window.setTimeout(go, 150);
  else frame.onload = () => window.setTimeout(go, 150);
}

export function printProposal(p: Pick<PlanProposal, 'name' | 'summary' | 'week' | 'routines' | 'newExercises'>, resolve: (id: string) => Exercise | undefined) {
  printHtml(printablePlan(p, resolve));
}

export async function printCurrentPlan(resolve: (id: string) => Exercise | undefined) {
  const file = await exportPlanFile();
  printHtml(printablePlan({ name: file.name, summary: '', week: file.week, routines: file.routines, newExercises: file.exercises }, resolve));
}
