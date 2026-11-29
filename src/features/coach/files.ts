import { exportPlanFile } from '@/db/repos/plan';
import { planFileName, type PlanFile } from '@/domain/plan/share';

/** Saving and sharing plan files. Nothing leaves the device unless the person shares it. */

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
