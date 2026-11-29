import { Download, Share } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTheme, type Accent } from '@/app/theme';
import { useExerciseLibrary, useProfile, useSetting } from '@/db/hooks';
import { loadPrintablePlan, loadPrintableRoutine } from '@/db/repos/plan';
import { printableFromProposal, type PrintablePlan } from '@/domain/plan/printable';
import type { PlanProposal } from '@/domain/plan/proposal';
import { Button } from '@/ui/Button';
import { Sheet } from '@/ui/Sheet';
import { Switch } from '@/ui/Switch';
import { toast, toastError } from '@/ui/toast';
import { Mascot } from '../mascot/Mascot';
import { canShareFile, downloadPdf, makePdf, sharePdf, type MadePdf } from './exportPdf';
import './pdf.css';

export type PdfSource =
  | { kind: 'plan' }
  | { kind: 'proposal'; proposal: Pick<PlanProposal, 'name' | 'summary' | 'basedOn' | 'week' | 'routines' | 'newExercises'> }
  | { kind: 'routine'; templateId: number };

const TICKS_KEY = 'pdfTicks';

type State = { status: 'working' } | { status: 'ready'; pdf: MadePdf; title: string } | { status: 'error'; message: string };

/**
 * The PDF of a plan or a routine, made on the device as soon as the sheet
 * opens; then shared (Guardar en Archivos, Imprimir, WhatsApp…) or downloaded.
 */
export function PdfSheet({ source, onClose }: { source: PdfSource | null; onClose: () => void }) {
  const { accent } = useTheme();
  const { resolve, loading } = useExerciseLibrary();
  const profile = useProfile();
  const [ticksSetting, setTicks] = useSetting<boolean>(TICKS_KEY, true);
  const ticks = ticksSetting ?? true;
  const [result, setResult] = useState<{ source: PdfSource; ticks: boolean; accent: Accent; state: State } | null>(null);
  const owner = profile?.name?.trim() || undefined;
  const open = source !== null;
  const waiting = loading || profile === undefined || ticksSetting === undefined;

  // Made again when the source, the boxes or the accent change.
  useEffect(() => {
    if (!source || waiting) return;
    let live = true;
    const done = (state: State) => live && setResult({ source, ticks, accent, state });
    (async () => {
      const plan: PrintablePlan =
        source.kind === 'plan' ? await loadPrintablePlan() : source.kind === 'routine' ? await loadPrintableRoutine(source.templateId) : printableFromProposal(source.proposal, resolve, { owner });
      const pdf = await makePdf(plan, accent, { ticks });
      done({ status: 'ready', pdf, title: plan.title });
    })().catch((e: unknown) => done({ status: 'error', message: e instanceof Error ? e.message : 'No se pudo crear el PDF.' }));
    return () => {
      live = false;
    };
  }, [source, waiting, ticks, accent, owner, resolve]);

  // A result only counts for the request it answered; anything else is still being made.
  const state: State = result && result.source === source && result.ticks === ticks && result.accent === accent ? result.state : { status: 'working' };
  const ready = state.status === 'ready' ? state : null;
  const shareable = ready ? canShareFile(ready.pdf.file) : false;

  const share = async () => {
    if (!ready) return;
    try {
      if (await sharePdf(ready.pdf.file, ready.title)) onClose();
    } catch (e) {
      toastError(e);
    }
  };
  const download = () => {
    if (!ready) return;
    downloadPdf(ready.pdf.file);
    toast('PDF descargado', { tone: 'success' });
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={source?.kind === 'routine' ? 'Rutina en PDF' : 'Plan en PDF'}
      description="Se crea en tu dispositivo con tus colores; no se envía a ningún sitio."
      footer={
        <div className="vstack" style={{ gap: 8, width: '100%' }}>
          {shareable ? (
            <>
              <Button block icon={<Share />} disabled={!ready} loading={state.status === 'working'} onClick={() => void share()}>
                Compartir o guardar
              </Button>
              <Button block variant="ghost" icon={<Download />} disabled={!ready} onClick={download}>
                Descargar
              </Button>
            </>
          ) : (
            <Button block icon={<Download />} disabled={!ready} loading={state.status === 'working'} onClick={download}>
              Descargar PDF
            </Button>
          )}
        </div>
      }
    >
      <div className="vstack" style={{ gap: 14 }}>
        <div className="pdf-preview" aria-live="polite">
          <Mascot expression={state.status === 'working' ? 'thinking' : state.status === 'error' ? 'concerned' : 'happy'} size={60} />
          <div className="grow" style={{ minWidth: 0 }}>
            <p className="pdf-preview__title truncate">{ready ? ready.title : state.status === 'error' ? 'No se pudo crear' : 'Preparando tu PDF…'}</p>
            <p className="pdf-preview__text">
              {ready
                ? `${ready.pdf.pages} ${ready.pdf.pages === 1 ? 'página' : 'páginas'} · A4 · ${Math.max(1, Math.round(ready.pdf.file.size / 1024))} KB`
                : state.status === 'error'
                  ? state.message
                  : 'Portada, semana, rutinas y notas, con Rumbi.'}
            </p>
          </div>
        </div>
        <div className="pdf-option">
          <div className="grow">
            <p className="pdf-option__title">Casillas para marcar series</p>
            <p className="pdf-option__text">Una casilla por serie, para tachar en el gimnasio.</p>
          </div>
          <Switch checked={ticks} onChange={(v) => void setTicks(v)} label="Casillas para marcar series" />
        </div>
        {shareable && <p className="pdf-hint">Desde «Compartir o guardar» puedes guardarlo en Archivos, imprimirlo o enviarlo.</p>}
      </div>
    </Sheet>
  );
}
