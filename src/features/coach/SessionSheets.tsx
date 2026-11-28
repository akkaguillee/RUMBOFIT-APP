import { Check, Repeat2, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { alternativesFor, swapOpenSets } from '@/domain/coach/local';
import { ADAPT_REASONS, type AdaptReason, type SessionChange } from '@/domain/coach/types';
import { platesFor, warmupRamp } from '@/domain/plan/progression';
import { muscleShort } from '@/domain/training/catalog';
import { uid } from '@/domain/training/stats';
import type { Exercise, Workout, WorkoutExercise } from '@/domain/types';
import { formatNumber, parseDecimal } from '@/domain/units';
import { Button } from '@/ui/Button';
import { cx } from '@/ui/cx';
import { TextAreaField, TextField } from '@/ui/Field';
import { Segmented } from '@/ui/Segmented';
import { Sheet } from '@/ui/Sheet';
import { toast, toastError } from '@/ui/toast';
import { adaptSession, applySessionAnswer, useAiAvailable, type AdaptAnswer } from './engine';
import { useCoachConsent } from '@/db/repos/coach';
import './coach.css';

type Resolve = (id: string) => Exercise | undefined;
const kg = (n: number) => formatNumber(n, n % 1 ? 2 : 0);

/** Plates on each side of the bar for a load, and a warm-up ramp to get there. */
export function PlateSheet({ open, onClose, initialKg }: { open: boolean; onClose: () => void; initialKg?: number }) {
  // null: follow the set's weight until the person types their own.
  const [typed, setTyped] = useState<string | null>(null);
  const [bar, setBar] = useState<'20' | '15' | '10'>('20');
  const value = typed ?? (initialKg ? String(initialKg).replace('.', ',') : '');
  const setValue = setTyped;
  const close = () => {
    setTyped(null);
    onClose();
  };
  const total = parseDecimal(value) ?? 0;
  const barKg = Number(bar);
  const load = platesFor(total, barKg);
  const below = total > 0 && total < barKg;
  return (
    <Sheet open={open} onClose={close} title="Discos por lado" description="Cuánto cargar a cada lado de la barra con los discos habituales.">
      <div className="vstack" style={{ gap: 16 }}>
        <div className="hstack" style={{ gap: 12, alignItems: 'flex-end' }}>
          <TextField label="Peso total" inputMode="decimal" suffix="kg" value={value} onChange={(e) => setValue(e.target.value)} />
          <Segmented
            label="Barra"
            options={[
              { value: '20', label: '20 kg' },
              { value: '15', label: '15 kg' },
              { value: '10', label: '10 kg' },
            ]}
            value={bar}
            onChange={setBar}
          />
        </div>
        {total > 0 && !below && (
          <div className="plates">
            <div className="plates__bar" aria-hidden="true">
              <span className="plates__sleeve" />
              <span className="plates__stack">
                {[...load.perSide].reverse().map((p, i) => (
                  <span key={i} className="plates__plate" style={{ height: 40 + Math.min(70, p * 3) }}>
                    {kg(p)}
                  </span>
                ))}
              </span>
              <span className="plates__shaft" />
              <span className="plates__stack">
                {load.perSide.map((p, i) => (
                  <span key={i} className="plates__plate" style={{ height: 40 + Math.min(70, p * 3) }}>
                    {kg(p)}
                  </span>
                ))}
              </span>
              <span className="plates__sleeve" />
            </div>
            <p className="t-small" style={{ margin: 0 }}>
              {load.perSide.length ? 'En cada lado:' : 'Solo la barra.'}
            </p>
            {load.perSide.length > 0 && (
              <div className="plates__list">
                {load.perSide.map((p, i) => (
                  <span key={i}>{kg(p)} kg</span>
                ))}
              </div>
            )}
            {load.leftover > 0 && <p className="t-small" style={{ color: 'var(--warn-text)', margin: 0 }}>Faltan {kg(load.leftover)} kg por lado que no se pueden poner con discos estándar.</p>}
            {total >= barKg + 20 && (
              <p className="t-small" style={{ margin: 0, textAlign: 'center' }}>
                Calentamiento sugerido: {warmupRamp(total, barKg).map((w) => `${kg(w.kg)} × ${w.reps}`).join(' · ')}
              </p>
            )}
          </div>
        )}
        {below && <p className="t-small">El peso es menor que la barra de {bar} kg.</p>}
      </div>
    </Sheet>
  );
}

/** Another exercise for when the machine is taken: unfinished sets move to it. */
export function SwapSheet({
  open,
  onClose,
  exercise,
  inSession,
  resolve,
  onSwap,
}: {
  open: boolean;
  onClose: () => void;
  exercise: WorkoutExercise | null;
  inSession: string[];
  resolve: Resolve;
  onSwap: (fn: (exs: WorkoutExercise[]) => WorkoutExercise[]) => void;
}) {
  if (!exercise) return null;
  const options = alternativesFor(exercise.exerciseId, inSession, resolve, exercise.subs);
  const started = exercise.sets.some((s) => s.done);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Cambiar ejercicio"
      description={started ? 'Las series que ya hiciste se quedan; las que faltan pasan al ejercicio que elijas.' : 'Elige otro ejercicio que trabaje lo mismo.'}
    >
      {options.length ? (
        <ul className="list">
          {options.map((id, i) => {
            const ex = resolve(id);
            if (!ex) return null;
            return (
              <li key={id}>
                <button
                  type="button"
                  className="pick-row"
                  onClick={() => {
                    onSwap((exs) => swapOpenSets(exs, exercise.uid, id, uid));
                    onClose();
                    toast(`Cambiado a ${ex.name}`);
                  }}
                >
                  <span className="grow">
                    <span className="list-row__title" style={{ display: 'block' }}>
                      {ex.name}
                    </span>
                    <span className="list-row__sub">
                      {muscleShort(ex.muscle)} · {ex.equipment}
                      {i < (exercise.subs?.length ?? 0) ? ' · alternativa de tu plan' : ''}
                    </span>
                  </span>
                  <Repeat2 aria-hidden="true" style={{ width: 18, color: 'var(--accent-text)' }} />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="t-small">No hay alternativas parecidas en tu biblioteca. Puedes añadir otro ejercicio desde «Añadir ejercicio».</p>
      )}
    </Sheet>
  );
}

const describeChange = (c: SessionChange, w: Workout, resolve: Resolve) => {
  const name = (uidOrId: string) => resolve(w.exercises.find((e) => e.uid === uidOrId)?.exerciseId ?? uidOrId)?.name ?? 'ejercicio';
  switch (c.type) {
    case 'swap':
      return `${name(c.exerciseUid)} → ${resolve(c.to)?.name ?? 'otro ejercicio'}`;
    case 'sets':
      return `${name(c.exerciseUid)}: ${c.sets === 0 ? 'ninguna serie más' : `${c.sets} ${c.sets === 1 ? 'serie' : 'series'} más`}`;
    case 'reps':
      return `${name(c.exerciseUid)}: ${c.reps} repeticiones`;
    case 'weight':
      return `${name(c.exerciseUid)}: ${c.pct > 0 ? '+' : ''}${c.pct} % de carga`;
    case 'skip':
      return `${name(c.exerciseUid)}: dejarlo por hoy`;
    case 'rest':
      return `${name(c.exerciseUid)}: descanso de ${c.restSec} s`;
    case 'add':
      return `Añadir ${resolve(c.exerciseId)?.name ?? 'ejercicio'} (${c.sets} × ${c.durationSec ? `${c.durationSec} s` : (c.reps ?? '')})`;
  }
};

/** "Pregunta al coach" during a workout: what is going on, and changes to the rest of today's session. */
export function AdaptSheet({
  open,
  onClose,
  workout,
  focusUid,
  resolve,
}: {
  open: boolean;
  onClose: () => void;
  workout: Workout;
  focusUid?: string;
  resolve: Resolve;
}) {
  const ai = useAiAvailable();
  const consent = useCoachConsent();
  const aiReady = !!ai && !!consent;
  const [reason, setReason] = useState<AdaptReason | null>(null);
  const [note, setNote] = useState('');
  const [chosen, setFocus] = useState<string | undefined>(undefined);
  const [answer, setAnswer] = useState<AdaptAnswer | null>(null);
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const focus = chosen ?? focusUid ?? workout.exercises.find((e) => e.sets.some((s) => !s.done))?.uid;
  // Every visit starts clean.
  const close = () => {
    setReason(null);
    setNote('');
    setFocus(undefined);
    setAnswer(null);
    onClose();
  };

  const ask = async () => {
    if (!reason || workout.id === undefined) return;
    setBusy(true);
    try {
      const res = await adaptSession(workout.id, reason, note.trim(), focus, aiReady);
      if (!res) {
        toast('Para esto necesito el coach con IA. Cuéntamelo con otro motivo o ajusta la sesión a mano.', { tone: 'info', duration: 5000 });
        return;
      }
      setAnswer(res);
      setPicked(res.changes.map((_, i) => i));
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  const apply = async () => {
    if (!answer || workout.id === undefined) return;
    try {
      await applySessionAnswer(
        workout.id,
        picked.map((i) => answer.changes[i]!),
      );
      toast('Sesión ajustada');
      close();
    } catch (e) {
      toastError(e);
    }
  };

  const open_ = workout.exercises.filter((e) => e.sets.some((s) => !s.done));

  return (
    <Sheet
      open={open}
      onClose={close}
      title="Pregunta al coach"
      description="Cuéntame qué pasa y ajusto lo que te queda de hoy. Las series que ya hiciste no se tocan."
      footer={
        answer ? (
          <div className="coach-sheet-actions">
            <Button variant="secondary" onClick={() => setAnswer(null)}>
              Otra cosa
            </Button>
            <Button icon={<Check />} disabled={!picked.length} onClick={() => void apply()}>
              Aplicar
            </Button>
          </div>
        ) : (
          <Button block loading={busy} disabled={!reason} icon={<Sparkles />} onClick={() => void ask()}>
            Ajustar mi sesión
          </Button>
        )
      }
    >
      {!answer ? (
        <div className="vstack" style={{ gap: 16 }}>
          <div className="adapt-reasons" role="group" aria-label="Qué está pasando">
            {ADAPT_REASONS.filter((r) => aiReady || r.id !== 'other').map((r) => (
              <button key={r.id} type="button" className="adapt-reason pressable" aria-pressed={reason === r.id} onClick={() => setReason(r.id)}>
                {r.label}
              </button>
            ))}
          </div>
          {(reason === 'busy' || reason === 'pain') && open_.length > 1 && (
            <label className="field">
              <span className="field__label">¿Con qué ejercicio?</span>
              <div className="input-wrap">
                <select className="input" value={focus} onChange={(e) => setFocus(e.target.value)}>
                  {open_.map((e) => (
                    <option key={e.uid} value={e.uid}>
                      {resolve(e.exerciseId)?.name ?? 'Ejercicio'}
                    </option>
                  ))}
                </select>
              </div>
            </label>
          )}
          {aiReady && (
            <TextAreaField label="Algo más (opcional)" rows={2} maxLength={300} placeholder="Por ejemplo: me queda media hora" value={note} onChange={(e) => setNote(e.target.value)} />
          )}
          {!aiReady && <p className="t-small" style={{ color: 'var(--text-3)' }}>Ajuste calculado en tu dispositivo.</p>}
        </div>
      ) : (
        <div className="vstack" style={{ gap: 14 }}>
          <p style={{ margin: 0 }}>{answer.reply}</p>
          {answer.changes.length > 0 && (
            <ul className="coach-changes__list">
              {answer.changes.map((c, i) => {
                const on = picked.includes(i);
                return (
                  <li key={i} className="coach-change">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={on}
                      className="coach-change__check"
                      aria-label={describeChange(c, workout, resolve)}
                      onClick={() => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]))}
                    >
                      {on && <Check aria-hidden="true" />}
                    </button>
                    <div className="grow">
                      <p className={cx('coach-change__what')}>{describeChange(c, workout, resolve)}</p>
                      <p className="coach-change__why">{c.why}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {answer.offline && <p className="t-small" style={{ color: 'var(--text-3)', margin: 0 }}>Calculado en tu dispositivo.</p>}
        </div>
      )}
    </Sheet>
  );
}
