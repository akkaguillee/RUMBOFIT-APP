import { CircleCheck, FileUp, Info, Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { importHistory, previewHistory, type HistoryPreview } from '@/db/repos/historyImport';
import { formatDate } from '@/domain/dates';
import type { HistoryError, WeightUnit } from '@/domain/training/historyImport';
import { Button } from '@/ui/Button';
import { Segmented } from '@/ui/Segmented';
import { Sheet } from '@/ui/Sheet';
import { toast, toastError } from '@/ui/toast';

const ERRORS: Record<HistoryError, string> = {
  empty: 'El archivo está vacío.',
  unrecognised: 'No reconocemos este archivo. Usa la exportación en CSV de Strong, Hevy o FitNotes.',
  'no-sets': 'El archivo no tiene series que importar.',
};

const HOW: { app: string; where: string }[] = [
  { app: 'Strong', where: 'Ajustes › Exportar datos de Strong' },
  { app: 'Hevy', where: 'Perfil › Ajustes › Exportar e importar datos › Exportar entrenamientos' },
  { app: 'FitNotes', where: 'Ajustes › Hoja de cálculo › Exportar CSV' },
];

/**
 * Entreno › Historial › «Importar historial»: brings the sessions logged in
 * Strong, Hevy or FitNotes into RUMBO, so records, charts and the muscle map
 * start with the whole history. Importing the same file twice adds nothing.
 */
export function HistoryImportSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState<string | null>(null);
  const [unit, setUnit] = useState<WeightUnit>('kg');
  const [preview, setPreview] = useState<HistoryPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setText(null);
    setPreview(null);
    setError(null);
    setUnit('kg');
  };
  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const read = async (source: string, u: WeightUnit) => {
    setError(null);
    const p = await previewHistory(source, u);
    if ('error' in p) {
      setPreview(null);
      setError(ERRORS[p.error]);
    } else setPreview(p);
  };

  return (
    <Sheet
      open={open}
      onClose={close}
      locked={busy}
      title="Importar historial"
      description="Tus sesiones de Strong, Hevy o FitNotes, con sus series, pesos y notas."
      footer={
        preview ? (
          <Button
            block
            loading={busy}
            disabled={!preview.fresh}
            icon={<CircleCheck />}
            onClick={async () => {
              setBusy(true);
              try {
                const { sessions, exercises } = await importHistory(preview.file);
                toast(`${sessions === 1 ? '1 sesión importada' : `${sessions} sesiones importadas`}${exercises ? ` · ${exercises === 1 ? '1 ejercicio nuevo' : `${exercises} ejercicios nuevos`}` : ''}`, { tone: 'success' });
                setBusy(false);
                close();
              } catch (e) {
                setBusy(false);
                toastError(e);
              }
            }}
          >
            {preview.fresh ? `Importar ${preview.fresh === 1 ? '1 sesión' : `${preview.fresh} sesiones`}` : 'Ya está todo importado'}
          </Button>
        ) : (
          <Button block icon={<FileUp />} onClick={() => fileRef.current?.click()}>
            Elegir archivo CSV
          </Button>
        )
      }
    >
      <input
        ref={fileRef}
        type="file"
        accept=".csv,text/csv,text/plain"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          if (f.size > 25 * 1024 * 1024) return setError('El archivo es demasiado grande (máximo 25 MB).');
          const t = await f.text();
          setText(t);
          await read(t, unit);
        }}
      />
      <div className="vstack hist-import">
        {!preview && (
          <>
            <ol className="hist-import__steps">
              {HOW.map((h) => (
                <li key={h.app}>
                  <strong>{h.app}</strong>
                  <span>{h.where}</span>
                </li>
              ))}
            </ol>
            <p className="hist-import__note">
              <Info aria-hidden="true" />
              El archivo se lee en este dispositivo: no se envía a ningún sitio.
            </p>
          </>
        )}
        {error && (
          <p className="hist-import__error" role="alert">
            {error}
          </p>
        )}
        {preview && (
          <>
            <div className="hist-import__summary">
              <span className="t-eyebrow">{preview.file.app}</span>
              <span className="hist-import__big">{preview.fresh === 1 ? '1 sesión' : `${preview.fresh} sesiones`}</span>
              <span className="t-small t-muted">
                Del {formatDate.long(preview.range.from)} al {formatDate.long(preview.range.to)}
              </span>
            </div>
            <ul className="hist-import__facts">
              <li>
                <CircleCheck aria-hidden="true" />
                {preview.recognised === 1 ? '1 ejercicio reconocido' : `${preview.recognised} ejercicios reconocidos`} en el catálogo
              </li>
              {preview.created.length > 0 && (
                <li>
                  <Sparkles aria-hidden="true" />
                  <span>
                    {preview.created.length === 1 ? 'Se creará 1 ejercicio propio' : `Se crearán ${preview.created.length} ejercicios propios`}:{' '}
                    <span className="t-muted">
                      {preview.created.slice(0, 6).join(', ')}
                      {preview.created.length > 6 ? ` y ${preview.created.length - 6} más` : ''}
                    </span>
                  </span>
                </li>
              )}
              {preview.duplicates > 0 && (
                <li>
                  <Info aria-hidden="true" />
                  {preview.duplicates === 1 ? '1 sesión ya estaba en RUMBO' : `${preview.duplicates} sesiones ya estaban en RUMBO`} y no se repetirá
                </li>
              )}
            </ul>
            {preview.file.unitUnknown && (
              <div className="field">
                <p className="field__label" aria-hidden="true">
                  ¿En qué unidad están los pesos del archivo?
                </p>
                <Segmented
                label="¿En qué unidad están los pesos del archivo?"
                options={[
                  { value: 'kg', label: 'Kilos (kg)' },
                  { value: 'lb', label: 'Libras (lb)' },
                ]}
                value={unit}
                onChange={(u) => {
                  setUnit(u);
                  if (text) void read(text, u);
                }}
                block
              />
              </div>
            )}
            <button type="button" className="link-btn" onClick={() => fileRef.current?.click()} disabled={busy}>
              Elegir otro archivo
            </button>
          </>
        )}
      </div>
    </Sheet>
  );
}
