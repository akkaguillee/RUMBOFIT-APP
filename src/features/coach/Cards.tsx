import { ArrowRight, Check, CheckCircle2, Eye, Sparkles, Undo2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { usePlan, useSetting, useTemplates } from '@/db/hooks';
import { PLAN_UNDO_KEY, undoPlanChange, type PlanUndo } from '@/db/repos/plan';
import { planChangeStale } from '@/domain/coach/changes';
import { CHANGE_LABEL, type CoachMessage, type Debrief, type PlanChange } from '@/domain/coach/types';
import { WEEKDAY_LABELS } from '@/domain/dates';
import type { Exercise } from '@/domain/types';
import { Button } from '@/ui/Button';
import { cx } from '@/ui/cx';
import { ProgressRing } from '@/ui/ProgressRing';
import { toast, toastError } from '@/ui/toast';
import { applyChangesMessage } from './engine';

type Resolve = (id: string) => Exercise | undefined;

function describe(c: PlanChange, resolve: Resolve, templateName: (id: number) => string): string {
  const ex = (id: string) => resolve(id)?.name ?? 'ejercicio';
  switch (c.type) {
    case 'swap':
      return `${templateName(c.templateId)}: ${ex(c.exerciseId)} → ${ex(c.to)}`;
    case 'sets':
      return `${templateName(c.templateId)}: ${ex(c.exerciseId)} a ${c.sets} series`;
    case 'reps':
      return `${templateName(c.templateId)}: ${ex(c.exerciseId)} a ${c.repsMax ? `${c.repsMin}–${c.repsMax}` : c.repsMin} repeticiones`;
    case 'rest':
      return `${templateName(c.templateId)}: descanso de ${ex(c.exerciseId)} a ${c.restSec} s`;
    case 'add':
      return `${templateName(c.templateId)}: añadir ${ex(c.exerciseId)} (${c.sets} × ${c.durationSec ? `${c.durationSec} s` : c.repsMax ? `${c.repsMin}–${c.repsMax}` : (c.repsMin ?? '')})`;
    case 'remove':
      return `${templateName(c.templateId)}: quitar ${ex(c.exerciseId)}`;
    case 'day':
      return `${WEEKDAY_LABELS[c.weekday]}: ${c.templateId === null ? 'descanso' : templateName(c.templateId)}`;
  }
}

export function ChangesCard({ message, resolve }: { message: CoachMessage; resolve: Resolve }) {
  const templates = useTemplates();
  const plan = usePlan();
  const [undo] = useSetting<PlanUndo | null>(PLAN_UNDO_KEY, null);
  const changes = useMemo(() => message.changes ?? [], [message.changes]);
  const [picked, setPicked] = useState<number[]>(() => changes.map((_, i) => i));
  const [busy, setBusy] = useState(false);
  if (!templates || !plan) return null;
  const state = { templates, plan };
  const name = (id: number) => templates.find((t) => t.id === id)?.name ?? 'Rutina';
  const applied = message.applied;

  const apply = async () => {
    const chosen = picked.filter((i) => !planChangeStale(changes[i]!, state));
    if (!chosen.length) return;
    setBusy(true);
    try {
      await applyChangesMessage(
        message,
        chosen.map((i) => changes[i]!),
        chosen,
      );
      toast(chosen.length === 1 ? 'Cambio aplicado a tu plan' : `${chosen.length} cambios aplicados a tu plan`, {
        action: { label: 'Deshacer', onClick: () => void undoPlanChange().then((ok) => ok && toast('Cambios deshechos', { tone: 'info' })) },
      });
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  if (!changes.length) return null;
  return (
    <div className="coach-changes">
      <ul className="coach-changes__list">
        {changes.map((c, i) => {
          const stale = applied ? null : planChangeStale(c, state);
          const on = applied ? applied.indexes.includes(i) : picked.includes(i) && !stale;
          return (
            <li key={i} className={cx('coach-change', stale && 'coach-change--stale', applied && !on && 'coach-change--skipped')}>
              <button
                type="button"
                className="coach-change__check"
                role="checkbox"
                aria-checked={on}
                disabled={!!applied || !!stale}
                onClick={() => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]))}
                aria-label={describe(c, resolve, name)}
              >
                {on && <Check aria-hidden="true" />}
              </button>
              <div className="grow">
                <p className="coach-change__kind">{CHANGE_LABEL[c.type]}</p>
                <p className="coach-change__what">{describe(c, resolve, name)}</p>
                <p className="coach-change__why">{c.why}</p>
                {stale && <p className="coach-change__stale">{stale}</p>}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="coach-plan__actions">
        {applied ? (
          <>
            <span className="coach-applied">
              <Check aria-hidden="true" /> {applied.indexes.length === 1 ? 'Cambio aplicado' : `${applied.indexes.length} cambios aplicados`}
            </span>
            {undo && (
              <Button size="sm" variant="ghost" icon={<Undo2 />} onClick={() => void undoPlanChange().then((ok) => ok && toast('Cambios deshechos', { tone: 'info' }))}>
                Deshacer
              </Button>
            )}
          </>
        ) : (
          <Button size="sm" icon={<CheckCircle2 />} loading={busy} disabled={!picked.length} onClick={() => void apply()}>
            Aplicar {picked.length === changes.length ? 'cambios' : `${picked.length} de ${changes.length}`}
          </Button>
        )}
      </div>
    </div>
  );
}

export function DebriefCard({ debrief }: { debrief: Debrief }) {
  const tone = debrief.score >= 8 ? 'good' : debrief.score >= 5 ? 'accent' : 'warn';
  return (
    <div className="coach-debrief">
      <div className="coach-debrief__score">
        <ProgressRing value={debrief.score / 10} size={64} stroke={6} tone={tone === 'warn' ? 'accent' : tone} label={`Puntuación ${debrief.score} de 10`} />
        <span className="coach-debrief__num" aria-hidden="true">
          {debrief.score}
          <small>/10</small>
        </span>
      </div>
      <div className="coach-debrief__lists">
        <DebriefList icon={<Sparkles />} title="Lo que salió bien" items={debrief.good} />
        <DebriefList icon={<Eye />} title="A vigilar" items={debrief.watch} />
        <DebriefList icon={<ArrowRight />} title="La próxima vez" items={debrief.next} />
      </div>
    </div>
  );
}

function DebriefList({ icon, title, items }: { icon: React.ReactNode; title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="coach-debrief__group">
      <p className="coach-debrief__title">
        <span aria-hidden="true">{icon}</span>
        {title}
      </p>
      <ul>
        {items.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </div>
  );
}
