import { Download, Share } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTheme } from '@/app/theme';
import { usePhotos, useProfile, useWeights } from '@/db/hooks';
import { formatDate, todayKey, type DateKey } from '@/domain/dates';
import { photoSessions, printablePhotos } from '@/domain/photos';
import { Button } from '@/ui/Button';
import { Sheet } from '@/ui/Sheet';
import { toast, toastError } from '@/ui/toast';
import { Mascot } from '../mascot/Mascot';
import { canShareFile, downloadPdf, makePhotosPdf, sharePdf, type MadePdf } from '../pdf/exportPdf';
import '../pdf/pdf.css';

type State = { status: 'working' } | { status: 'ready'; pdf: MadePdf; title: string } | { status: 'error'; message: string };

/**
 * Progresos › Fotos › Exportar: the evolution PDF (every chosen date, the
 * before and after of each pose, the weight logged then, Rumbi and a motto),
 * made on the device as soon as the sheet opens; then shared or downloaded.
 * The photos never leave the device unless the person shares the PDF.
 */
export function PhotosPdfSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { accent } = useTheme();
  const photos = usePhotos();
  const weights = useWeights();
  const profile = useProfile();
  const sessions = useMemo(() => photoSessions(photos ?? []), [photos]);
  const [left, setLeft] = useState<ReadonlySet<DateKey>>(new Set());
  const chosen = useMemo(() => sessions.filter((s) => !left.has(s.date)), [sessions, left]);
  const key = `${accent}|${chosen.map((s) => `${s.date}:${Object.values(s.photos).map((p) => p?.id).join('.')}`).join(',')}`;
  const [result, setResult] = useState<{ key: string; state: State } | null>(null);
  const waiting = photos === undefined || weights === undefined || profile === undefined;

  // Made again (shortly after the last change) when the dates or the accent change.
  useEffect(() => {
    if (!open || waiting || !chosen.length) return;
    let live = true;
    const timer = window.setTimeout(() => {
      const today = todayKey();
      const data = printablePhotos(chosen, { weights: weights ?? [], units: profile?.units ?? 'metric', owner: profile?.name, today });
      makePhotosPdf(data, accent, today)
        .then((pdf) => live && setResult({ key, state: { status: 'ready', pdf, title: data.title } }))
        .catch((e: unknown) => live && setResult({ key, state: { status: 'error', message: e instanceof Error ? e.message : 'No se pudo crear el PDF.' } }));
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [open, waiting, key, chosen, weights, profile, accent]);

  const state: State = result && result.key === key ? result.state : { status: 'working' };
  const ready = state.status === 'ready' ? state : null;
  const shareable = ready ? canShareFile(ready.pdf.file) : false;
  const shots = chosen.reduce((n, s) => n + Object.keys(s.photos).length, 0);

  const toggle = (date: DateKey) =>
    setLeft((prev) => {
      const next = new Set(prev);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });

  const share = async () => {
    if (!ready) return;
    try {
      if (await sharePdf(ready.pdf.file, 'Tu evolución')) onClose();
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
      title="Tu evolución en PDF"
      description="Se crea en tu dispositivo con tus colores; tus fotos no se envían a ningún sitio."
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
            <p className="pdf-preview__title truncate">{ready ? 'Tu evolución' : state.status === 'error' ? 'No se pudo crear' : 'Preparando tu PDF…'}</p>
            <p className="pdf-preview__text">
              {ready
                ? `${ready.pdf.pages} ${ready.pdf.pages === 1 ? 'página' : 'páginas'} · A4 · ${Math.max(1, Math.round(ready.pdf.file.size / 1024))} KB`
                : state.status === 'error'
                  ? state.message
                  : 'Antes y después de cada postura, todas tus fechas y una frase de Rumbi.'}
            </p>
          </div>
        </div>
        <div>
          <p className="pdf-option__title">Fechas en el PDF</p>
          <p className="pdf-option__text">
            {chosen.length === sessions.length ? 'Todas' : `${chosen.length} de ${sessions.length}`} · {shots} {shots === 1 ? 'foto' : 'fotos'}. Toca una fecha para quitarla o volver a ponerla.
          </p>
        </div>
        <div className="chip-row" role="group" aria-label="Fechas en el PDF">
          {[...sessions].reverse().map((s) => {
            const on = !left.has(s.date);
            const n = Object.keys(s.photos).length;
            return (
              <button
                key={s.date}
                type="button"
                className="chip"
                aria-pressed={on}
                disabled={on && chosen.length === 1}
                onClick={() => toggle(s.date)}
                aria-label={`${formatDate.long(s.date)}, ${n} ${n === 1 ? 'foto' : 'fotos'}`}
              >
                {formatDate.dayMonth(s.date)} · {n}
              </button>
            );
          })}
        </div>
        {shareable && <p className="pdf-hint">Desde «Compartir o guardar» puedes guardarlo en Archivos, imprimirlo o enviarlo: tú decides con quién.</p>}
      </div>
    </Sheet>
  );
}
