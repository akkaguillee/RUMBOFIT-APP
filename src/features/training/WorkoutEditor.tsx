import { ArrowDown, ArrowUp, Check, Copy, Disc3, History, Layers, Lightbulb, Link2, MessageCircleQuestion, MoreHorizontal, Plus, Repeat2, Target, Timer, Trash2, TrendingUp, Unlink2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useRef, useState, type PointerEvent } from 'react';
import { useSetting } from '@/db/hooks';
import { newSet } from '@/db/repos/training';
import { EFFORT_SCALE_KEY, effortTag, effortTone, KIND_INFO, pyramid, type EffortScale } from '@/domain/training/effort';
import { supersetsOf, type SupersetInfo } from '@/domain/training/supersets';
import { uid } from '@/domain/training/stats';
import { muscleLabel } from '@/domain/training/catalog';
import { lastPerformance } from '@/domain/training/stats';
import type { Exercise, ExerciseMeasure, SetEntry, Workout, WorkoutExercise } from '@/domain/types';
import { formatNumber, parseDecimal } from '@/domain/units';
import { IconButton } from '@/ui/Button';
import { cx } from '@/ui/cx';
import { spring } from '@/ui/motion';
import { toast } from '@/ui/toast';
import { SetMenuSheet } from './SetMenuSheet';
import { durationToInput, formatSet, parseDuration, REST_OPTIONS } from './format';

type Mutate = (fn: (exs: WorkoutExercise[]) => WorkoutExercise[]) => void;

interface EditorProps {
  exercises: WorkoutExercise[];
  onChange: Mutate;
  resolve: (id: string) => Exercise | undefined;
  history: Workout[];
  excludeId?: number;
  mode: 'live' | 'log';
  onSetDone?: (exercise: WorkoutExercise) => void;
  /** Live tools: change the exercise, plate maths, ask the coach. */
  onTool?: (tool: SessionTool, exercise: WorkoutExercise) => void;
  /** Focus mode: draw only this exercise (the others still count for supersets and moves). */
  only?: string;
}

export type SessionTool = 'swap' | 'plates' | 'ask';

/** A barbell lift, where plate maths helps. */
const isBarbell = (e?: Exercise) => !!e && e.measure === 'weight_reps' && /^barra(?! fija| baja)/i.test(e.equipment);

export function WorkoutEditor({ exercises, onChange, resolve, history, excludeId, mode, onSetDone, onTool, only }: EditorProps) {
  const current = mode === 'live' ? exercises.find((ex) => ex.sets.some((s) => !s.done))?.uid : undefined;
  const [storedScale] = useSetting<EffortScale>(EFFORT_SCALE_KEY, 'rpe');
  const scale: EffortScale = storedScale ?? 'rpe';
  const supersets = supersetsOf(exercises);
  return (
    <div className="vstack">
      <AnimatePresence initial={false}>
        {exercises.map((ex, i) =>
          only && ex.uid !== only ? null : (
          <motion.div
            key={ex.uid}
            layout
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, height: 0, marginTop: 0, transition: { duration: 0.2 } }}
            transition={spring.soft}
          >
            <ExerciseCard
              ex={ex}
              index={i}
              count={exercises.length}
              exercise={resolve(ex.exerciseId)}
              previous={lastPerformance(history, ex.exerciseId, excludeId)}
              onChange={onChange}
              mode={mode}
              current={current === ex.uid}
              onSetDone={onSetDone}
              onTool={onTool}
              superset={supersets.get(ex.uid)}
              next={exercises[i + 1]}
              scale={scale}
            />
          </motion.div>
          ),
        )}
      </AnimatePresence>
    </div>
  );
}

interface CardProps {
  ex: WorkoutExercise;
  index: number;
  count: number;
  exercise?: Exercise;
  previous: SetEntry[] | null;
  onChange: Mutate;
  mode: 'live' | 'log';
  current: boolean;
  onSetDone?: (exercise: WorkoutExercise) => void;
  onTool?: (tool: SessionTool, exercise: WorkoutExercise) => void;
  superset?: SupersetInfo;
  /** The exercise below, to start a superset with it. */
  next?: WorkoutExercise;
  scale: EffortScale;
}

function ExerciseCard({ ex, index, count, exercise, previous, onChange, mode, current, onSetDone, onTool, superset, next, scale }: CardProps) {
  const [editing, setEditing] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const measure: ExerciseMeasure = exercise?.measure ?? 'weight_reps';
  const done = ex.sets.filter((s) => s.done).length;

  const update = (fn: (e: WorkoutExercise) => WorkoutExercise) => onChange((exs) => exs.map((e) => (e.uid === ex.uid ? fn(e) : e)));
  const move = (delta: number) =>
    onChange((exs) => {
      const arr = [...exs];
      const [item] = arr.splice(index, 1);
      arr.splice(index + delta, 0, item!);
      return arr;
    });

  const usePrevious = () =>
    previous &&
    update((e) => ({
      ...e,
      sets: previous.map((p, i) => ({
        ...(e.sets[i] ?? newSet()),
        kg: p.kg,
        reps: p.reps,
        durationSec: p.durationSec,
        distanceKm: p.distanceKm,
        done: e.sets[i]?.done ?? false,
      })),
    }));

  const linkNext = () =>
    next &&
    onChange((exs) => {
      const group = ex.superset ?? next.superset ?? `ss-${uid()}`;
      return exs.map((e) => (e.uid === ex.uid || e.uid === next.uid ? { ...e, superset: group } : e));
    });
  const unlink = () =>
    onChange((exs) => {
      const group = ex.superset;
      const rest = exs.map((e) => (e.uid === ex.uid ? { ...e, superset: undefined } : e));
      // A superset of one is no superset.
      const left = rest.filter((e) => e.superset === group);
      return left.length === 1 ? rest.map((e) => (e.superset === group ? { ...e, superset: undefined } : e)) : rest;
    });
  // The sets still to do become the pyramid in place (same rows), adding rows up to three.
  const makePyramid = () =>
    update((e) => {
      const base = e.sets.find((x) => !x.done) ?? e.sets[0] ?? newSet();
      const open = e.sets.filter((x) => !x.done);
      const steps = pyramid(base, Math.max(3, open.length));
      let k = 0;
      const sets = e.sets.map((x) => (x.done ? x : { ...x, ...steps[k++]! }));
      while (k < steps.length) sets.push(newSet(steps[k++]!));
      return { ...e, sets };
    });
  const copySet = (setUid: string) =>
    update((e) => {
      const i = e.sets.findIndex((x) => x.uid === setUid);
      if (i < 0) return e;
      const src = e.sets[i]!;
      const copy = newSet({ kg: src.kg, reps: src.reps, durationSec: src.durationSec, distanceKm: src.distanceKm, kind: src.kind });
      return { ...e, sets: [...e.sets.slice(0, i + 1), copy, ...e.sets.slice(i + 1)] };
    });
  const removeSet = (setUid: string) => {
    const i = ex.sets.findIndex((x) => x.uid === setUid);
    const removed = ex.sets[i];
    if (!removed) return;
    update((e) => ({ ...e, sets: e.sets.filter((x) => x.uid !== setUid) }));
    toast(`Serie ${i + 1} eliminada`, {
      action: { label: 'Deshacer', onClick: () => update((e) => ({ ...e, sets: [...e.sets.slice(0, i), removed, ...e.sets.slice(i)] })) },
    });
  };
  const menuSet = ex.sets.find((x) => x.uid === menuFor);
  const menuIndex = ex.sets.findIndex((x) => x.uid === menuFor);

  return (
    <section
      className={cx('ex-card glass', current && 'is-current', superset && 'in-superset', superset?.pos === 1 && 'is-ss-first', superset && superset.pos === superset.size && 'is-ss-last')}
      aria-label={exercise?.name ?? 'Ejercicio'}
    >
      <header className="ex-card__head">
        <div className="grow">
          {current && <span className="ex-card__now">Ejercicio actual</span>}
          {superset && (
            <span className="ex-card__ss">
              <Link2 aria-hidden="true" /> Superserie {superset.letter} · {superset.pos}/{superset.size}
            </span>
          )}
          <h3 className="ex-card__name">{exercise?.name ?? 'Ejercicio eliminado'}</h3>
          <p className="ex-card__meta">
            {exercise ? muscleLabel(exercise.muscle) : ''} · {done}/{ex.sets.length} series
            {mode === 'live' && (
              <>
                {' · '}
                <Timer aria-hidden="true" style={{ width: 12, height: 12, display: 'inline', verticalAlign: '-1px' }} /> {ex.restSec} s
              </>
            )}
          </p>
        </div>
        <IconButton label={editing ? 'Terminar edición' : 'Editar ejercicio'} size="sm" tone={editing ? 'accent' : 'default'} onClick={() => setEditing((v) => !v)} aria-pressed={editing}>
          {editing ? <Check /> : <MoreHorizontal />}
        </IconButton>
      </header>

      {editing && (
        <div className="ex-card__tools">
          <IconButton label="Subir ejercicio" size="sm" onClick={() => move(-1)} disabled={index === 0}>
            <ArrowUp />
          </IconButton>
          <IconButton label="Bajar ejercicio" size="sm" onClick={() => move(1)} disabled={index === count - 1}>
            <ArrowDown />
          </IconButton>
          <label className="ex-card__rest">
            <span className="sr-only">Descanso entre series</span>
            <Timer aria-hidden="true" />
            <select value={ex.restSec} onChange={(e) => update((x) => ({ ...x, restSec: Number(e.target.value) }))} aria-label="Descanso entre series">
              {REST_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`}
                </option>
              ))}
            </select>
          </label>
          <IconButton label="Quitar ejercicio" size="sm" onClick={() => onChange((exs) => exs.filter((e) => e.uid !== ex.uid))} style={{ marginLeft: 'auto' }}>
            <Trash2 />
          </IconButton>
          <div className="ex-card__more">
            {ex.superset && superset ? (
              <button type="button" className="link-btn" onClick={unlink}>
                <Unlink2 aria-hidden="true" /> Separar de la superserie
              </button>
            ) : (
              next && (
                <button type="button" className="link-btn" onClick={linkNext}>
                  <Link2 aria-hidden="true" /> Superserie con el siguiente
                </button>
              )
            )}
            {measure !== 'distance_time' && (
              <button type="button" className="link-btn" aria-pressed={!!ex.perSide} onClick={() => update((e) => ({ ...e, perSide: !e.perSide || undefined }))}>
                <Layers aria-hidden="true" /> {ex.perSide ? 'Por lado: sí' : 'Por lado'}
              </button>
            )}
            {measure === 'weight_reps' && (
              <button type="button" className="link-btn" onClick={makePyramid}>
                <TrendingUp aria-hidden="true" /> Pirámide
              </button>
            )}
          </div>
        </div>
      )}

      {mode === 'live' && ex.target && done < ex.sets.length && (
        <p className="coach-target">
          <Target aria-hidden="true" />
          <span>
            <b>Objetivo de hoy.</b> {ex.target}
          </span>
        </p>
      )}
      {mode === 'live' && ex.cue && (
        <p className="coach-cue">
          <Lightbulb aria-hidden="true" /> {ex.cue}
        </p>
      )}
      {mode === 'live' && onTool && done < ex.sets.length && (
        <div className="coach-tools">
          <button type="button" className="coach-tool pressable" onClick={() => onTool('swap', ex)}>
            <Repeat2 aria-hidden="true" /> {ex.subs?.length ? 'Máquina ocupada' : 'Cambiar ejercicio'}
          </button>
          {isBarbell(exercise) && (
            <button type="button" className="coach-tool pressable" onClick={() => onTool('plates', ex)}>
              <Disc3 aria-hidden="true" /> Discos
            </button>
          )}
          <button type="button" className="coach-tool pressable" onClick={() => onTool('ask', ex)}>
            <MessageCircleQuestion aria-hidden="true" /> Pregunta al coach
          </button>
        </div>
      )}

      {previous && (
        <div className="ex-card__prev">
          <History aria-hidden="true" />
          <span className="grow truncate">Última vez: {previous.map((s) => formatSet(s, measure)).join(' · ')}</span>
          <button type="button" className="link-btn" onClick={usePrevious}>
            <Copy aria-hidden="true" /> Usar
          </button>
        </div>
      )}

      <div className={cx('set-table', `set-table--${measure}`, mode === 'log' && 'set-table--log')} role="table" aria-label={`Series de ${exercise?.name ?? 'ejercicio'}`}>
        <div className="set-row set-row--head" role="row">
          <span role="columnheader">Serie</span>
          {measure === 'weight_reps' && (
            <>
              <span role="columnheader">kg</span>
              <span role="columnheader">{ex.perSide ? 'Reps/lado' : 'Reps'}</span>
            </>
          )}
          {measure === 'reps' && <span role="columnheader">{ex.perSide ? 'Reps/lado' : 'Reps'}</span>}
          {measure === 'time' && <span role="columnheader">Tiempo (m:ss)</span>}
          {measure === 'distance_time' && (
            <>
              <span role="columnheader">km</span>
              <span role="columnheader">Tiempo</span>
            </>
          )}
          <span role="columnheader" className="sr-only">
            {editing ? 'Acciones' : mode === 'live' ? 'Completada' : ''}
          </span>
        </div>
        <AnimatePresence initial={false}>
          {ex.sets.map((s, si) => (
            <SetRow
              key={s.uid}
              set={s}
              index={si}
              total={ex.sets.length}
              measure={measure}
              mode={mode}
              editing={editing}
              placeholder={previous?.[si] ?? previous?.[previous.length - 1]}
              scale={scale}
              onMenu={() => setMenuFor(s.uid)}
              onSwipe={(dir) => (dir === 'left' ? removeSet(s.uid) : copySet(s.uid))}
              onCommit={(patch) => update((e) => ({ ...e, sets: e.sets.map((x) => (x.uid === s.uid ? { ...x, ...patch } : x)) }))}
              onToggleDone={(patch) => {
                const willBeDone = !s.done;
                update((e) => ({
                  ...e,
                  sets: e.sets.map((x) => (x.uid === s.uid ? { ...x, ...patch, done: willBeDone, completedAt: willBeDone ? Date.now() : undefined } : x)),
                }));
                if (willBeDone) onSetDone?.(ex);
              }}
              onMove={(delta) =>
                update((e) => {
                  const arr = [...e.sets];
                  const [it] = arr.splice(si, 1);
                  arr.splice(si + delta, 0, it!);
                  return { ...e, sets: arr };
                })
              }
              onRemove={() => update((e) => ({ ...e, sets: e.sets.filter((x) => x.uid !== s.uid) }))}
            />
          ))}
        </AnimatePresence>
      </div>
      <button
        type="button"
        className="ex-card__add"
        onClick={() =>
          update((e) => {
            const last = e.sets[e.sets.length - 1];
            return { ...e, sets: [...e.sets, newSet({ kg: last?.kg, reps: last?.reps, durationSec: last?.durationSec, distanceKm: last?.distanceKm })] };
          })
        }
      >
        <Plus aria-hidden="true" /> Añadir serie
      </button>
      <SetMenuSheet
        open={!!menuSet}
        index={menuIndex}
        set={menuSet}
        scale={scale}
        onClose={() => setMenuFor(null)}
        onChange={(patch) => update((e) => ({ ...e, sets: e.sets.map((x) => (x.uid === menuFor ? { ...x, ...patch } : x)) }))}
        onCopy={() => {
          copySet(menuFor!);
          setMenuFor(null);
        }}
        onRemove={() => {
          removeSet(menuFor!);
          setMenuFor(null);
        }}
      />
    </section>
  );
}

interface RowProps {
  set: SetEntry;
  index: number;
  total: number;
  measure: ExerciseMeasure;
  mode: 'live' | 'log';
  editing: boolean;
  placeholder?: SetEntry;
  scale: EffortScale;
  onMenu: () => void;
  /** Swipe left deletes the set (with undo), right copies it. */
  onSwipe: (dir: 'left' | 'right') => void;
  onCommit: (patch: Partial<SetEntry>) => void;
  onToggleDone: (patch: Partial<SetEntry>) => void;
  onMove: (delta: number) => void;
  onRemove: () => void;
}

/** How far a set row must be dragged to delete (left) or copy (right) it. */
const SWIPE_PX = 72;

const numStr = (n?: number) => (n === undefined ? '' : formatNumber(n, 2).replace(/\./g, ''));

function SetRow({ set, index, total, measure, mode, editing, placeholder, scale, onMenu, onSwipe, onCommit, onToggleDone, onMove, onRemove }: RowProps) {
  const [swipe, setSwipe] = useState<'left' | 'right' | null>(null);
  // Swipe with plain pointer events: the row follows the finger through its
  // style (no re-render per frame); a mostly vertical move is left to scrolling.
  const rowRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ x: number; y: number; id: number; axis?: 'x' | 'y' } | null>(null);
  const onSwipeDown = (e: PointerEvent<HTMLDivElement>) => {
    // A finger or a pen: with a mouse, dragging in a field selects text (the set menu copies and deletes).
    if (editing || e.button !== 0 || e.pointerType === 'mouse') return;
    gesture.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onSwipeMove = (e: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    const el = rowRef.current;
    if (!g || !el || g.id !== e.pointerId) return;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (!g.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      if (g.axis === 'x') {
        try {
          el.setPointerCapture(e.pointerId);
        } catch {
          /* the pointer is already gone */
        }
      }
    }
    if (g.axis !== 'x') return;
    el.style.transition = 'none';
    el.style.transform = `translateX(${dx * 0.6}px)`;
    const next = dx < -SWIPE_PX ? 'left' : dx > SWIPE_PX ? 'right' : null;
    if (next !== swipe) setSwipe(next);
  };
  const onSwipeEnd = (e: PointerEvent<HTMLDivElement>) => {
    const g = gesture.current;
    const el = rowRef.current;
    gesture.current = null;
    if (!g || !el || g.axis !== 'x') return;
    const dx = e.clientX - g.x;
    el.style.transition = 'transform 200ms cubic-bezier(0.23, 1, 0.32, 1)';
    el.style.transform = '';
    setSwipe(null);
    if (dx < -SWIPE_PX) onSwipe('left');
    else if (dx > SWIPE_PX) onSwipe('right');
  };
  const [kg, setKg] = useState(numStr(set.kg));
  const [reps, setReps] = useState(set.reps === undefined ? '' : String(set.reps));
  const [dur, setDur] = useState(durationToInput(set.durationSec));
  const [km, setKm] = useState(numStr(set.distanceKm));
  const [err, setErr] = useState(false);
  const [dirty, setDirty] = useState(false);

  // Sync from storage when the set changes elsewhere (e.g. "Usar anterior"),
  // unless the user is editing this row. After a local commit we wait until
  // storage reflects it, so a stale snapshot never wipes what was just typed.
  const keyOf = (v: Partial<SetEntry>) => `${v.kg}|${v.reps}|${v.durationSec}|${v.distanceKm}`;
  const storedKey = keyOf(set);
  const [syncedKey, setSyncedKey] = useState(storedKey);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  if (pendingKey !== null) {
    if (storedKey === pendingKey) {
      setPendingKey(null);
      setSyncedKey(storedKey);
    }
  } else if (syncedKey !== storedKey && !dirty) {
    setSyncedKey(storedKey);
    setKg(numStr(set.kg));
    setReps(set.reps === undefined ? '' : String(set.reps));
    setDur(durationToInput(set.durationSec));
    setKm(numStr(set.distanceKm));
  }

  const parse = (): Partial<SetEntry> | null => {
    const k = kg ? parseDecimal(kg) : undefined;
    const r = reps ? Number(reps) : undefined;
    const d = dur ? parseDuration(dur) : undefined;
    const dist = km ? parseDecimal(km) : undefined;
    if (k === null || d === null || dist === null) return null;
    if ((k ?? 0) < 0 || (k ?? 0) > 1000 || (r ?? 0) > 1000 || (dist ?? 0) > 1000) return null;
    return { kg: k, reps: r, durationSec: d, distanceKm: dist };
  };

  const commit = () => {
    if (!dirty) return;
    const p = parse();
    if (!p) {
      setErr(true);
      return;
    }
    setErr(false);
    setDirty(false);
    if (keyOf(p) !== storedKey) setPendingKey(keyOf(p));
    onCommit(p);
  };

  const change = (setter: (v: string) => void) => (v: string) => {
    setDirty(true);
    setErr(false);
    setter(v);
  };

  const toggle = () => {
    const p = parse();
    if (!p) {
      setErr(true);
      return;
    }
    // Fill empty fields with the previous session's values when completing a set.
    const filled = {
      kg: p.kg ?? (measure === 'weight_reps' ? placeholder?.kg : undefined),
      reps: p.reps ?? (measure === 'weight_reps' || measure === 'reps' ? placeholder?.reps : undefined),
      durationSec: p.durationSec ?? (measure === 'time' || measure === 'distance_time' ? placeholder?.durationSec : undefined),
      distanceKm: p.distanceKm ?? (measure === 'distance_time' ? placeholder?.distanceKm : undefined),
    };
    const ok =
      measure === 'weight_reps' || measure === 'reps' ? (filled.reps ?? 0) > 0 : measure === 'time' ? (filled.durationSec ?? 0) > 0 : (filled.durationSec ?? 0) > 0 || (filled.distanceKm ?? 0) > 0;
    if (!set.done && !ok) {
      setErr(true);
      return;
    }
    setDirty(false);
    if (keyOf(filled) !== storedKey) setPendingKey(keyOf(filled));
    onToggleDone(filled);
  };

  const inputProps = (label: string) => ({
    className: cx('set-input', err && 'is-error'),
    onBlur: commit,
    'aria-label': `${label}, serie ${index + 1}`,
    'aria-invalid': err || undefined,
    onKeyDown: (e: React.KeyboardEvent) => e.key === 'Enter' && (e.target as HTMLInputElement).blur(),
  });

  return (
    <motion.div
      role="row"
      className={cx('set-row', set.done && mode === 'live' && 'is-done')}
      data-swipe={swipe ?? undefined}
      ref={rowRef}
      onPointerDown={onSwipeDown}
      onPointerMove={onSwipeMove}
      onPointerUp={onSwipeEnd}
      onPointerCancel={onSwipeEnd}
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.2 }}
    >
      <span role="cell" className="set-row__n">
        {editing ? (
          index + 1
        ) : (
          <button
            type="button"
            className="set-n"
            data-kind={set.kind && set.kind !== 'normal' ? set.kind : undefined}
            onClick={onMenu}
            aria-label={`Serie ${index + 1}${set.kind && set.kind !== 'normal' ? `, ${KIND_INFO[set.kind].label.toLowerCase()}` : ''}${set.rpe ? `, ${effortTag(set.rpe, scale)}` : ''}. Tipo, esfuerzo y opciones`}
          >
            <span className="set-n__main">{set.kind && set.kind !== 'normal' ? KIND_INFO[set.kind].short : index + 1}</span>
            {set.rpe !== undefined && (
              <span className="set-n__eff" data-tone={effortTone(set.rpe)}>
                {scale === 'rpe' ? set.rpe : set.rpe <= 6 ? '4+' : 10 - set.rpe}
              </span>
            )}
          </button>
        )}
      </span>
      {measure === 'weight_reps' && (
        <>
          <span role="cell">
            <input inputMode="decimal" value={kg} placeholder={placeholder?.kg !== undefined ? numStr(placeholder.kg) : '0'} onChange={(e) => change(setKg)(e.target.value)} {...inputProps('Peso en kg')} />
          </span>
          <span role="cell">
            <input inputMode="numeric" value={reps} placeholder={placeholder?.reps !== undefined ? String(placeholder.reps) : '0'} onChange={(e) => change(setReps)(e.target.value.replace(/\D/g, ''))} {...inputProps('Repeticiones')} />
          </span>
        </>
      )}
      {measure === 'reps' && (
        <span role="cell">
          <input inputMode="numeric" value={reps} placeholder={placeholder?.reps !== undefined ? String(placeholder.reps) : '0'} onChange={(e) => change(setReps)(e.target.value.replace(/\D/g, ''))} {...inputProps('Repeticiones')} />
        </span>
      )}
      {measure === 'time' && (
        <span role="cell">
          <input inputMode="numeric" value={dur} placeholder={placeholder?.durationSec ? durationToInput(placeholder.durationSec) : '0:00'} onChange={(e) => change(setDur)(e.target.value)} {...inputProps('Tiempo')} />
        </span>
      )}
      {measure === 'distance_time' && (
        <>
          <span role="cell">
            <input inputMode="decimal" value={km} placeholder={placeholder?.distanceKm !== undefined ? numStr(placeholder.distanceKm) : '0'} onChange={(e) => change(setKm)(e.target.value)} {...inputProps('Distancia en km')} />
          </span>
          <span role="cell">
            <input inputMode="numeric" value={dur} placeholder={placeholder?.durationSec ? durationToInput(placeholder.durationSec) : '0:00'} onChange={(e) => change(setDur)(e.target.value)} {...inputProps('Tiempo')} />
          </span>
        </>
      )}
      <span role="cell" className="set-row__end">
        {editing ? (
          <span className="set-row__tools">
            <button type="button" className="set-tool" aria-label={`Subir serie ${index + 1}`} onClick={() => onMove(-1)} disabled={index === 0}>
              <ArrowUp />
            </button>
            <button type="button" className="set-tool" aria-label={`Bajar serie ${index + 1}`} onClick={() => onMove(1)} disabled={index === total - 1}>
              <ArrowDown />
            </button>
            <button type="button" className="set-tool set-tool--danger" aria-label={`Eliminar serie ${index + 1}`} onClick={onRemove}>
              <X />
            </button>
          </span>
        ) : mode === 'live' ? (
          <motion.button
            type="button"
            className="set-check"
            aria-pressed={set.done}
            aria-label={set.done ? `Desmarcar serie ${index + 1}` : `Completar serie ${index + 1}`}
            onClick={toggle}
            whileTap={{ scale: 0.85 }}
          >
            <AnimatePresence initial={false}>
              {set.done && (
                <motion.span key="c" initial={{ scale: 0, rotate: -45 }} animate={{ scale: 1, rotate: 0 }} exit={{ scale: 0 }} transition={spring.bouncy} style={{ display: 'grid' }}>
                  <Check strokeWidth={3} />
                </motion.span>
              )}
            </AnimatePresence>
          </motion.button>
        ) : null}
      </span>
    </motion.div>
  );
}
