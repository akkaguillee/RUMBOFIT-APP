import { AlertTriangle, CalendarCheck, Check, FileText, Lightbulb, Repeat2, Share2, Undo2, Wand2 } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { useSetting } from '@/db/hooks';
import { ACTIVE_PLAN_KEY, PLAN_UNDO_KEY, undoPlanChange, type ActivePlan, type PlanUndo } from '@/db/repos/plan';
import type { CoachMessage } from '@/domain/coach/types';
import { WEEKDAY_LABELS, WEEKDAY_SHORT } from '@/domain/dates';
import { NEW_PREFIX, routineMinutes, routineSets, type PlanProposal, type ProposalExercise } from '@/domain/plan/proposal';
import { planToFile, prescription } from '@/domain/plan/share';
import { muscleShort } from '@/domain/training/catalog';
import type { Exercise } from '@/domain/types';
import { Button } from '@/ui/Button';
import { cheer } from '@/ui/cheer';
import { cx } from '@/ui/cx';
import { Sheet } from '@/ui/Sheet';
import { Switch } from '@/ui/Switch';
import { toast, toastError } from '@/ui/toast';
import { applyProposalMessage } from './engine';
import { PdfSheet } from '../pdf/PdfSheet';
import { shareOrDownload } from './files';

const SOURCE_LABEL: Record<PlanProposal['source'], string> = {
  coach: 'Propuesta del coach',
  builder: 'Plan creado con tus respuestas',
  starter: 'Plan de inicio',
  import: 'Plan importado',
};

interface Props {
  message: CoachMessage;
  resolve: (id: string) => Exercise | undefined;
  canRefine: boolean;
  onRefine: (proposal: PlanProposal) => void;
}

export function ProposalCard({ message, resolve, canRefine, onRefine }: Props) {
  const p = message.proposal!;
  const [tab, setTab] = useState(() => p.week.find(Boolean) ?? p.routines[0]?.key ?? '');
  const [applyOpen, setApplyOpen] = useState(false);
  const [pdfOpen, setPdfOpen] = useState(false);
  const pdfSource = useMemo(() => (pdfOpen ? ({ kind: 'proposal', proposal: p } as const) : null), [pdfOpen, p]);
  const [undo] = useSetting<PlanUndo | null>(PLAN_UNDO_KEY, null);
  const routine = p.routines.find((r) => r.key === tab) ?? p.routines[0];
  const applied = !!message.applied;

  const nameOf = (id: string) =>
    id.startsWith(NEW_PREFIX) ? (p.newExercises.find((n) => n.key === id.slice(NEW_PREFIX.length))?.name ?? 'Ejercicio nuevo') : (resolve(id)?.name ?? 'Ejercicio');
  const isNew = (id: string) => id.startsWith(NEW_PREFIX);

  const share = async () => {
    try {
      const file = planToFile(
        p.routines.map((r, i) => ({
          id: i + 1,
          name: r.name,
          muscleGroups: r.muscleGroups,
          why: r.why,
          exercises: r.exercises.map((e) => ({ ...e, exerciseId: e.exerciseId })),
          createdAt: 0,
          updatedAt: 0,
        })),
        p.week.map((k, weekday) => {
          const idx = p.routines.findIndex((r) => r.key === k);
          return idx >= 0 ? { weekday, label: p.routines[idx]!.name, muscleGroups: [], templateId: idx + 1, rest: false } : { weekday, label: 'Descanso', muscleGroups: [], rest: true };
        }),
        resolve,
        p.name,
      );
      // New exercises keep their own entry in the file.
      file.exercises.push(...p.newExercises.filter((n) => !file.exercises.some((x) => x.key === n.key)));
      file.summary = p.summary;
      const how = await shareOrDownload(file);
      if (how === 'downloaded') toast('Plan descargado como archivo de RUMBO');
    } catch (e) {
      toastError(e);
    }
  };

  return (
    <div className="coach-plan">
      <div className="coach-plan__head">
        <span className="coach-plan__eyebrow">{SOURCE_LABEL[p.source]}</span>
        <h3 className="coach-plan__name">{p.name}</h3>
        {p.summary && <p className="coach-plan__summary">{p.summary}</p>}
      </div>

      <ol className="coach-week" aria-label="Semana del plan">
        {p.week.map((key, i) => {
          const r = p.routines.find((x) => x.key === key);
          return (
            <li key={i}>
              <button
                type="button"
                className={cx('coach-week__day', r && 'coach-week__day--on', r && r.key === routine?.key && 'coach-week__day--current')}
                disabled={!r}
                onClick={() => r && setTab(r.key)}
                aria-label={`${WEEKDAY_LABELS[i]}: ${r ? r.name : 'descanso'}`}
              >
                <span className="coach-week__letter">{WEEKDAY_SHORT[i]}</span>
                <span className="coach-week__dot" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ol>

      {p.routines.length > 1 && (
        <div className="coach-tabs" role="tablist" aria-label="Rutinas del plan">
          {p.routines.map((r) => (
            <button key={r.key} type="button" role="tab" aria-selected={r.key === routine?.key} className="coach-tabs__tab pressable" onClick={() => setTab(r.key)}>
              {r.name}
            </button>
          ))}
        </div>
      )}

      <AnimatePresence mode="wait" initial={false}>
        {routine && (
          <motion.div
            key={routine.key}
            className="coach-routine"
            role="tabpanel"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="coach-routine__meta">
              <span>{routine.exercises.length} ejercicios</span>
              <span>{routineSets(routine)} series</span>
              <span>≈ {routineMinutes(routine)} min</span>
              {routine.muscleGroups.length > 0 && <span>{routine.muscleGroups.slice(0, 4).map(muscleShort).join(' · ')}</span>}
            </div>
            {routine.why && <p className="coach-routine__why">{routine.why}</p>}
            <ol className="coach-exlist">
              {routine.exercises.map((e, i) => (
                <ExerciseRow key={`${e.exerciseId}-${i}`} index={i} e={e} name={nameOf(e.exerciseId)} fresh={isNew(e.exerciseId)} subs={e.subs?.map(nameOf)} />
              ))}
            </ol>
          </motion.div>
        )}
      </AnimatePresence>

      {message.review && message.review.length > 0 && (
        <div className="coach-flags" role="note">
          <p className="coach-flags__title">
            <AlertTriangle aria-hidden="true" /> Revisa estos ejercicios
          </p>
          <ul>
            {message.review.slice(0, 8).map((r, i) => (
              <li key={i}>
                <span className="coach-flags__line">{r.line}</span>
                <span className="coach-flags__match">{r.matched ? `→ ${r.matched}` : '→ se creará como ejercicio tuyo'}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="coach-plan__actions">
        {applied ? (
          <>
            <span className="coach-applied">
              <Check aria-hidden="true" /> Guardado en tu entreno
            </span>
            {undo && (
              <Button
                size="sm"
                variant="ghost"
                icon={<Undo2 />}
                onClick={async () => {
                  if (await undoPlanChange()) toast('Has vuelto a tu plan anterior', { tone: 'info' });
                }}
              >
                Deshacer
              </Button>
            )}
          </>
        ) : (
          <>
            <Button size="sm" icon={<CalendarCheck />} onClick={() => setApplyOpen(true)}>
              Guardar plan
            </Button>
            {canRefine && (
              <Button size="sm" variant="secondary" icon={<Wand2 />} onClick={() => onRefine(p)}>
                Pedir cambios
              </Button>
            )}
          </>
        )}
        <span className="grow" />
        <Button size="sm" variant="ghost" icon={<FileText />} aria-label="Guardar en PDF" onClick={() => setPdfOpen(true)}>
          <span className="coach-hide-sm">PDF</span>
        </Button>
        <Button size="sm" variant="ghost" icon={<Share2 />} aria-label="Exportar el plan" onClick={() => void share()}>
          <span className="coach-hide-sm">Exportar</span>
        </Button>
      </div>

      <ApplySheet open={applyOpen} onClose={() => setApplyOpen(false)} message={message} />
      <PdfSheet source={pdfSource} onClose={() => setPdfOpen(false)} />
    </div>
  );
}

function ExerciseRow({ index, e, name, fresh, subs }: { index: number; e: ProposalExercise; name: string; fresh: boolean; subs?: string[] }) {
  const [open, setOpen] = useState(false);
  const long = (e.why?.length ?? 0) > 120;
  return (
    <li className="coach-ex">
      <span className="coach-ex__n" aria-hidden="true">
        {index + 1}
      </span>
      <div className="coach-ex__body">
        <div className="coach-ex__top">
          <span className="coach-ex__name">
            {name}
            {fresh && <span className="coach-ex__new">nuevo</span>}
          </span>
          <span className="coach-ex__dose">
            {prescription(e)}
            {e.restSec > 0 && <span className="coach-ex__rest"> · {e.restSec} s</span>}
          </span>
        </div>
        {e.why && (
          <p className={cx('coach-ex__why', long && !open && 'coach-ex__why--clamp')}>
            {e.why}
            {long && (
              <button type="button" className="coach-more" onClick={() => setOpen(!open)}>
                {open ? 'Ver menos' : 'Ver más'}
              </button>
            )}
          </p>
        )}
        {e.note && (
          <p className="coach-ex__cue">
            <Lightbulb aria-hidden="true" /> {e.note}
          </p>
        )}
        {subs && subs.length > 0 && (
          <p className="coach-ex__subs">
            <Repeat2 aria-hidden="true" /> Si está ocupado: {subs.join(', ')}
          </p>
        )}
      </div>
    </li>
  );
}

function ApplySheet({ open, onClose, message }: { open: boolean; onClose: () => void; message: CoachMessage }) {
  const [schedule, setSchedule] = useState(true);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [active] = useSetting<ActivePlan | null>(ACTIVE_PLAN_KEY, null);
  const p = message.proposal!;
  const days = p.week.filter(Boolean).length;

  const apply = async () => {
    setBusy(true);
    try {
      await applyProposalMessage(message, { schedule, replacePrevious: replace && !!active });
      onClose();
      cheer();
      toast(schedule ? '¡Plan guardado! Ya lo tienes en tu semana.' : 'Rutinas añadidas a tus plantillas', {
        action: {
          label: 'Deshacer',
          onClick: () => void undoPlanChange().then((ok) => ok && toast('Has vuelto a tu plan anterior', { tone: 'info' })),
        },
      });
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Guardar este plan"
      description={`${p.routines.length} ${p.routines.length === 1 ? 'rutina' : 'rutinas'} y ${days} ${days === 1 ? 'día' : 'días'} de entreno por semana.`}
      footer={
        <Button block loading={busy} icon={<CalendarCheck />} onClick={() => void apply()}>
          Guardar plan
        </Button>
      }
    >
      <div className="vstack" style={{ gap: 16 }}>
        <div className="coach-option">
          <div className="grow">
            <p className="coach-option__title">Ponerlo en mi semana</p>
            <p className="coach-option__text">Cada rutina queda asignada a su día en Plan semanal. Si lo desactivas, solo se añaden a Plantillas.</p>
          </div>
          <Switch checked={schedule} onChange={setSchedule} label="Ponerlo en mi semana" />
        </div>
        {active && (
          <div className="coach-option">
            <div className="grow">
              <p className="coach-option__title">Sustituir «{active.name}»</p>
              <p className="coach-option__text">Quita las rutinas de tu plan anterior. Tus entrenamientos registrados no se tocan.</p>
            </div>
            <Switch checked={replace} onChange={setReplace} label={`Sustituir ${active.name}`} />
          </div>
        )}
        <p className="t-small" style={{ color: 'var(--text-3)' }}>
          Podrás deshacerlo justo después, y editar cada rutina cuando quieras desde Plantillas.
        </p>
      </div>
    </Sheet>
  );
}
