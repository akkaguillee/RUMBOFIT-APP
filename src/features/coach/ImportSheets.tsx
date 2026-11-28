import { ClipboardPaste, FileUp, Sparkles } from 'lucide-react';
import { useRef, useState } from 'react';
import { addCoachMessage } from '@/db/repos/coach';
import { trainingDaysOf } from '@/domain/plan/proposal';
import { STARTER_PLANS } from '@/domain/plan/starters';
import { Button } from '@/ui/Button';
import { TextAreaField } from '@/ui/Field';
import { Segmented } from '@/ui/Segmented';
import { Sheet } from '@/ui/Sheet';
import { toast, toastError } from '@/ui/toast';
import { importFile, importText } from './engine';

const EXAMPLE = `Lunes: Torso
Press banca 4x8 60kg
Remo con barra 4x10
Elevaciones laterales 3x12-15

Jueves: Pierna
Sentadilla 5x5 80kg
Peso muerto rumano 3x10
Plancha 3x45s`;

export function ImportSheet({ open, onClose, ai, onDone }: { open: boolean; onClose: () => void; ai: boolean; onDone: () => void }) {
  const [mode, setMode] = useState<'paste' | 'file'>('paste');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<'device' | 'ai' | 'file' | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const finish = () => {
    setText('');
    onClose();
    onDone();
  };

  const read = async (useAi: boolean) => {
    if (!text.trim()) return;
    setBusy(useAi ? 'ai' : 'device');
    try {
      // The AI reading runs in the conversation, so the sheet can close at once.
      if (useAi) {
        finish();
        await importText(text, true);
        return;
      }
      const res = await importText(text, false);
      if (res === 'empty') toast('No he encontrado ejercicios en el texto. Prueba con una línea por ejercicio, por ejemplo «Sentadilla 4x8 60kg».', { tone: 'info', duration: 6000 });
      else finish();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy('file');
    try {
      const res = await importFile(file, false);
      if (res === 'empty') toast('No he encontrado un plan en ese archivo.', { tone: 'info' });
      else finish();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      wide
      title="Importar un plan"
      description="Trae el plan que ya tienes: de tu entrenador, de una nota, de una hoja de cálculo o de otra persona con RUMBO."
      footer={
        mode === 'paste' ? (
          <div className="coach-sheet-actions">
            <Button block loading={busy === 'device'} disabled={!text.trim() || !!busy} icon={<ClipboardPaste />} onClick={() => void read(false)}>
              Leer plan
            </Button>
            {ai && (
              <Button block variant="secondary" loading={busy === 'ai'} disabled={!text.trim() || !!busy} icon={<Sparkles />} onClick={() => void read(true)}>
                Interpretar con el coach
              </Button>
            )}
          </div>
        ) : undefined
      }
    >
      <div className="vstack" style={{ gap: 16 }}>
        <Segmented
          label="Cómo importar"
          options={[
            { value: 'paste', label: 'Pegar texto' },
            { value: 'file', label: 'Archivo' },
          ]}
          value={mode}
          onChange={setMode}
          block
        />
        {mode === 'paste' ? (
          <>
            <TextAreaField
              label="Tu plan"
              hint="Una línea por ejercicio con series y repeticiones. Los días («Lunes», «Día A», «Pierna:») separan las rutinas."
              placeholder={EXAMPLE}
              value={text}
              rows={10}
              maxLength={12000}
              onChange={(e) => setText(e.target.value)}
            />
            {!ai && <p className="t-small" style={{ color: 'var(--text-3)' }}>Se lee en tu dispositivo: no se envía nada. Revisarás el resultado antes de guardarlo.</p>}
            {ai && (
              <p className="t-small" style={{ color: 'var(--text-3)' }}>
                «Leer plan» funciona en tu dispositivo. «Interpretar con el coach» envía el texto al coach con IA para planes más desordenados o en otro idioma.
              </p>
            )}
          </>
        ) : (
          <div className="coach-drop">
            <FileUp aria-hidden="true" />
            <p className="coach-drop__title">Archivo de plan</p>
            <p className="coach-drop__text">Un plan exportado desde RUMBO (.json), una hoja de cálculo en CSV (columnas Día, Ejercicio, Series, Repeticiones, Peso) o un texto (.txt).</p>
            <input ref={fileRef} type="file" accept=".json,.csv,.txt,application/json,text/csv,text/plain" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
            <Button loading={busy === 'file'} icon={<FileUp />} onClick={() => fileRef.current?.click()}>
              Elegir archivo
            </Button>
          </div>
        )}
      </div>
    </Sheet>
  );
}

export function StartersSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const pick = async (id: string) => {
    const s = STARTER_PLANS.find((x) => x.id === id);
    if (!s) return;
    const proposal = s.build();
    await addCoachMessage({ role: 'user', kind: 'text', text: `Quiero ver el plan de inicio «${s.title}».` });
    await addCoachMessage({ role: 'coach', kind: 'plan', proposal, offline: true, text: `Aquí tienes «${s.title}». ${s.sub} Puedes guardarlo tal cual y ajustarlo después.` });
    onClose();
    onDone();
  };
  return (
    <Sheet open={open} onClose={onClose} wide title="Planes de inicio" description="Planes clásicos listos para usar. Se guardan como rutinas normales que puedes editar.">
      <ul className="coach-starters">
        {STARTER_PLANS.map((s) => (
          <li key={s.id}>
            <button type="button" className="coach-starter pressable" onClick={() => void pick(s.id)}>
              <span className="coach-starter__days" aria-hidden="true">
                {s.days}
                <small>días</small>
              </span>
              <span className="grow">
                <span className="coach-starter__title">{s.title}</span>
                <span className="coach-starter__sub">{s.sub}</span>
                <span className="coach-starter__tags">
                  <span>{s.place}</span>
                  <span>{trainingDaysOf(s.build()).length} días por semana</span>
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
