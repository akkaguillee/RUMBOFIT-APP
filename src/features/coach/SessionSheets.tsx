import { Check, Repeat2, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { alternativesFor, swapOpenSets } from '@/domain/coach/local';
import { ADAPT_REASONS, type AdaptReason, type SessionChange } from '@/domain/coach/types';
import { warmupRamp } from '@/domain/plan/progression';
import { BAR_TYPES, PLATE_SETUP_KEY, STANDARD_PLATES, barWeight, inventory, loadBar, normalizePlateSetup, type PlateSetup } from '@/domain/training/plates';
import { useSetting } from '@/db/hooks';
import { muscleShort } from '@/domain/training/catalog';
import { uid } from '@/domain/training/stats';
import type { Exercise, Workout, WorkoutExercise } from '@/domain/types';
import { formatNumber, parseDecimal } from '@/domain/units';
import { Button } from '@/ui/Button';
import { cx } from '@/ui/cx';
import { SelectField, TextAreaField, TextField } from '@/ui/Field';
import { Sheet } from '@/ui/Sheet';
import { toast, toastError } from '@/ui/toast';
import { adaptSession, applySessionAnswer, useAiAvailable, type AdaptAnswer } from './engine';
import { useCoachConsent } from '@/db/repos/coach';
import './coach.css';

type Resolve = (id: string) => Exercise | undefined;
const kg = (n: number) => formatNumber(n, n % 1 ? 2 : 0);

/** Plates on each side of the bar, with the bars and plates the person has, and a warm-up ramp. */
export function PlateSheet({ open, onClose, initialKg }: { open: boolean; onClose: () => void; initialKg?: number }) {
  // null: follow the set's weight until the person types their own.
  const [typed, setTyped] = useState<string | null>(null);
  const [rawSetup, saveSetup] = useSetting<unknown>(PLATE_SETUP_KEY, null);
  // Local copy so quick changes in a row build on each other instead of on the last saved value.
  const [local, setLocal] = useState<PlateSetup | null>(null);
  const setup = local ?? normalizePlateSetup(rawSetup);
  const [mine, setMine] = useState(false);
  const [pick, setPick] = useState<'below' | 'above'>('below');
  const [barText, setBarText] = useState<string | null>(null);
  const value = typed ?? (initialKg ? String(initialKg).replace('.', ',') : '');
  const close = () => {
    setTyped(null);
    setMine(false);
    setLocal(null);
    onClose();
  };
  const update = (patch: Partial<PlateSetup>) => {
    const next = { ...setup, ...patch };
    setLocal(next);
    void saveSetup(next).catch(toastError);
  };
  const total = parseDecimal(value) ?? 0;
  const barKg = barWeight(setup);
  const result = total > 0 ? loadBar(total, setup) : null;
  const below = total > 0 && total < barKg;
  const shown = result?.exact ?? (pick === 'above' ? (result?.above ?? result?.below) : (result?.below ?? result?.above));
  const barType = BAR_TYPES.find((b) => b.id === setup.bar)!;
  return (
    <Sheet open={open} onClose={close} title="Discos por lado" description="Con tu barra y los discos que tienes.">
      <div className="vstack" style={{ gap: 16 }}>
        <TextField label="Peso total" inputMode="decimal" suffix="kg" value={value} onChange={(e) => setTyped(e.target.value)} />
        <div className="bar-picker" role="radiogroup" aria-label="Barra">
          {BAR_TYPES.map((b) => (
            <button
              key={b.id}
              type="button"
              role="radio"
              aria-checked={setup.bar === b.id}
              className="bar-chip pressable"
              onClick={() => {
                setBarText(null);
                update({ bar: b.id });
              }}
            >
              <span className="bar-chip__name">{b.name}</span>
              <span className="bar-chip__kg">{kg(barWeight(setup, b.id))} kg</span>
            </button>
          ))}
        </div>
        <div className="hstack" style={{ gap: 12, alignItems: 'flex-end' }}>
          <TextField
            label={`Peso de la barra (${barType.name.toLowerCase()})`}
            hint={barType.hint}
            inputMode="decimal"
            suffix="kg"
            fieldClassName="grow"
            value={barText ?? kg(barKg).replace('.', ',')}
            onChange={(e) => setBarText(e.target.value)}
            onBlur={() => {
              const v = barText === null ? null : parseDecimal(barText);
              if (v !== null && v >= 0 && v <= 60) update({ barKg: { ...setup.barKg, [setup.bar]: v } });
              setBarText(null);
            }}
          />
        </div>

        {result && !below && shown && (
          <div className="plates">
            {!result.exact && (
              <div className="plates__miss">
                <p className="t-small" style={{ margin: 0 }}>
                  Con tus discos no llegas a {kg(total)} kg justos. Lo más cercano:
                </p>
                <div className="plates__options" role="radiogroup" aria-label="Carga más cercana">
                  {result.below && (
                    <button type="button" role="radio" aria-checked={shown === result.below} className="chip" onClick={() => setPick('below')}>
                      {kg(result.below.total)} kg
                    </button>
                  )}
                  {result.above && (
                    <button type="button" role="radio" aria-checked={shown === result.above} className="chip" onClick={() => setPick('above')}>
                      {kg(result.above.total)} kg
                    </button>
                  )}
                </div>
              </div>
            )}
            <div className="plates__bar" aria-hidden="true">
              <span className="plates__sleeve" />
              <span className="plates__stack">
                {[...shown.perSide].reverse().map((p, i) => (
                  <span key={i} className="plates__plate" style={{ height: 40 + Math.min(70, p * 3) }}>
                    {kg(p)}
                  </span>
                ))}
              </span>
              <span className="plates__shaft" />
              <span className="plates__stack">
                {shown.perSide.map((p, i) => (
                  <span key={i} className="plates__plate" style={{ height: 40 + Math.min(70, p * 3) }}>
                    {kg(p)}
                  </span>
                ))}
              </span>
              <span className="plates__sleeve" />
            </div>
            <p className="t-small" style={{ margin: 0 }}>
              {shown.perSide.length ? `En cada lado${result.exact ? '' : ` (${kg(shown.total)} kg en total)`}:` : 'Solo la barra.'}
            </p>
            {shown.perSide.length > 0 && (
              <div className="plates__list">
                {shown.perSide.map((p, i) => (
                  <span key={i}>{kg(p)} kg</span>
                ))}
              </div>
            )}
            {shown.total >= barKg + 20 && (
              <p className="t-small" style={{ margin: 0, textAlign: 'center' }}>
                Calentamiento sugerido: {warmupRamp(shown.total, barKg).map((w) => `${kg(w.kg)} × ${w.reps}`).join(' · ')}
              </p>
            )}
          </div>
        )}
        {result && !below && !shown && <p className="t-small">Con tus discos no se puede cargar nada en esta barra. Revisa «Mis discos».</p>}
        {below && <p className="t-small">El peso es menor que la barra ({kg(barKg)} kg).</p>}

        <div className="plates-mine">
          <button type="button" className="plates-mine__toggle" aria-expanded={mine} onClick={() => setMine((m) => !m)}>
            Mis discos
            <span className="t-small t-muted">{mine ? 'Ocultar' : summary(setup)}</span>
          </button>
          {mine && (
            <ul className="plates-mine__list">
              {STANDARD_PLATES.map((p) => {
                const key = String(p);
                const v = setup.pairs[key];
                const current = v === undefined ? '0' : v === null ? 'all' : String(v);
                return (
                  <li key={p}>
                    <span className="plates-mine__kg">{kg(p)} kg</span>
                    <SelectField
                      label={`Pares de discos de ${kg(p)} kg`}
                      hideLabel
                      fieldClassName="plates-mine__select"
                      value={current}
                      options={PAIR_OPTIONS}
                      onChange={(e) => {
                        const n = e.target.value;
                        update({ pairs: { ...setup.pairs, [key]: n === 'all' ? null : Number(n) } });
                      }}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </Sheet>
  );
}

const PAIR_OPTIONS = [
  { value: 'all', label: 'Los que haga falta' },
  { value: '0', label: 'No tengo' },
  ...Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} ${i === 0 ? 'par' : 'pares'}` })),
];

function summary(s: PlateSetup): string {
  const inv = inventory(s);
  if (!inv.length) return 'Ninguno';
  if (inv.every((p) => p.count === Infinity) && inv.length >= 7) return 'Los de un gimnasio';
  return inv.map((p) => kg(p.kg)).join(' · ') + ' kg';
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
