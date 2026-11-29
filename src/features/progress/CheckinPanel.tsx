import { CalendarCheck, Pencil } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useCheckins, useCompletedWorkouts, usePlan } from '@/db/hooks';
import { saveCheckin } from '@/db/repos/checkins';
import { SCORE_LABELS, reviewWeekFor, rumbiReview, weekFacts, type Score, type WeeklyCheckin } from '@/domain/checkin';
import { addDays, formatDate, type DateKey } from '@/domain/dates';
import type { Profile, WeightEntry } from '@/domain/types';
import { formatNumber } from '@/domain/units';
import { Button } from '@/ui/Button';
import { TextAreaField } from '@/ui/Field';
import { GlassCard } from '@/ui/GlassCard';
import { cheer } from '@/ui/cheer';
import { toastError } from '@/ui/toast';
import { useToday } from '@/ui/useToday';
import { Mascot } from '../mascot/Mascot';

type Field = 'sleep' | 'energy' | 'stress';
const QUESTIONS: { field: Field; question: string }[] = [
  { field: 'sleep', question: '¿Cómo has dormido?' },
  { field: 'energy', question: '¿Qué tal de energía?' },
  { field: 'stress', question: '¿Y de estrés?' },
];

const range = (week: DateKey) => `Del ${formatDate.dayMonth(week)} al ${formatDate.dayMonth(addDays(week, 6))}`;
const signedKg = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${formatNumber(Math.abs(n), 1)} kg`;

/** Progreso › Semana: the weekly review with Rumbi, and the last weeks. */
export function CheckinPanel({ profile, weights }: { profile: Profile; weights: WeightEntry[] }) {
  const today = useToday();
  const week = reviewWeekFor(today);
  const checkins = useCheckins();
  const workouts = useCompletedWorkouts();
  const plan = usePlan();
  const current = checkins?.find((c) => c.week === week);
  const [editing, setEditing] = useState(false);
  const facts = useMemo(() => weekFacts(week, workouts ?? [], plan ?? [], weights, profile.trainingDays.length), [week, workouts, plan, weights, profile.trainingDays.length]);
  if (!checkins || !workouts || !plan) return null;
  const earlier = checkins.filter((c) => c.week < week);

  return (
    <div className="vstack">
      <GlassCard aria-labelledby="checkin-title" className="checkin-card">
        <div className="card__head">
          <h2 id="checkin-title" className="card__title">
            <CalendarCheck aria-hidden="true" /> Revisión semanal
          </h2>
          <span className="t-small t-muted">{range(week)}</span>
        </div>
        {current && !editing ? (
          <Review checkin={current} earlier={earlier} profile={profile} onEdit={() => setEditing(true)} />
        ) : (
          <CheckinForm week={week} facts={facts} initial={current} onSaved={() => setEditing(false)} />
        )}
      </GlassCard>

      {checkins.length > 0 && (
        <GlassCard aria-labelledby="checkin-history">
          <h2 id="checkin-history" className="card__title" style={{ marginBottom: 10 }}>
            Últimas semanas
          </h2>
          <ul className="checkin-history">
            {checkins.slice(0, 8).map((c) => (
              <li key={c.week}>
                <span className="checkin-history__week">{formatDate.dayMonth(c.week)}</span>
                <span className="checkin-history__scores">
                  {(['sleep', 'energy', 'stress'] as const).map((f) => (
                    <span key={f} className="checkin-dots" aria-label={`${f === 'sleep' ? 'Sueño' : f === 'energy' ? 'Energía' : 'Estrés'}: ${SCORE_LABELS[f][c[f] - 1]}`}>
                      <span className="checkin-dots__label" aria-hidden="true">
                        {f === 'sleep' ? 'Sueño' : f === 'energy' ? 'Energía' : 'Estrés'}
                      </span>
                      <span className="checkin-dots__row" aria-hidden="true" data-field={f}>
                        {[1, 2, 3, 4, 5].map((n) => (
                          <i key={n} data-on={n <= c[f]} />
                        ))}
                      </span>
                    </span>
                  ))}
                </span>
                <span className="checkin-history__facts t-small">
                  {c.sessionsPlanned ? `${c.sessionsDone}/${c.sessionsPlanned} sesiones` : `${c.sessionsDone} sesiones`}
                  {c.weightChange !== undefined ? ` · ${signedKg(c.weightChange)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </GlassCard>
      )}
    </div>
  );
}

function Facts({ facts }: { facts: Pick<WeeklyCheckin, 'sessionsDone' | 'sessionsPlanned' | 'weightAvg' | 'weightChange'> }) {
  return (
    <div className="checkin-facts">
      <div className="checkin-fact">
        <span className="checkin-fact__label">Sesiones</span>
        <span className="checkin-fact__value t-num">{facts.sessionsPlanned ? `${facts.sessionsDone} de ${facts.sessionsPlanned}` : facts.sessionsDone}</span>
      </div>
      <div className="checkin-fact">
        <span className="checkin-fact__label">Peso medio</span>
        <span className="checkin-fact__value t-num">
          {facts.weightAvg !== undefined ? `${formatNumber(facts.weightAvg, 1)} kg` : '—'}
          {facts.weightChange !== undefined && <small> {signedKg(facts.weightChange)}</small>}
        </span>
      </div>
    </div>
  );
}

function CheckinForm({
  week,
  facts,
  initial,
  onSaved,
}: {
  week: DateKey;
  facts: Pick<WeeklyCheckin, 'sessionsDone' | 'sessionsPlanned' | 'weightAvg' | 'weightChange'>;
  initial?: WeeklyCheckin;
  onSaved: () => void;
}) {
  const [scores, setScores] = useState<Partial<Record<Field, Score>>>(initial ? { sleep: initial.sleep, energy: initial.energy, stress: initial.stress } : {});
  const [note, setNote] = useState(initial?.note ?? '');
  const [busy, setBusy] = useState(false);
  const ready = !!(scores.sleep && scores.energy && scores.stress);
  return (
    <div className="vstack" style={{ gap: 16 }}>
      <p className="t-small" style={{ margin: 0 }}>
        Un minuto: cómo has estado y Rumbi te dice cómo enfocar la semana que viene.
      </p>
      <Facts facts={facts} />
      {QUESTIONS.map((q) => (
        <fieldset key={q.field} className="checkin-q">
          <legend className="checkin-q__title">{q.question}</legend>
          <div className="checkin-scale" role="radiogroup" aria-label={q.question}>
            {SCORE_LABELS[q.field].map((label, i) => {
              const v = (i + 1) as Score;
              return (
                <button key={v} type="button" role="radio" aria-checked={scores[q.field] === v} className="checkin-scale__opt pressable" data-field={q.field} onClick={() => setScores((s) => ({ ...s, [q.field]: v }))}>
                  <span className="checkin-scale__n t-num">{v}</span>
                  <span className="checkin-scale__label">{label}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
      <TextAreaField
        label="¿Algo que destacar? (opcional)"
        hint="Molestias, un logro, lo que quieras. Se queda en tu dispositivo."
        rows={2}
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <Button
        block
        disabled={!ready}
        loading={busy}
        onClick={async () => {
          if (!ready) return;
          setBusy(true);
          try {
            await saveCheckin({ week, sleep: scores.sleep!, energy: scores.energy!, stress: scores.stress!, note });
            cheer();
            onSaved();
          } catch (e) {
            toastError(e);
          } finally {
            setBusy(false);
          }
        }}
      >
        {initial ? 'Guardar cambios' : 'Guardar y ver qué dice Rumbi'}
      </Button>
    </div>
  );
}

function Review({ checkin, earlier, profile, onEdit }: { checkin: WeeklyCheckin; earlier: WeeklyCheckin[]; profile: Profile; onEdit: () => void }) {
  const review = rumbiReview(checkin, earlier, profile.goal);
  return (
    <div className="vstack" style={{ gap: 14 }}>
      <div className="checkin-rumbi">
        <Mascot expression={review.next === 'push' ? 'proud' : review.next === 'lighter' ? 'encouraging' : 'happy'} size={64} />
        <div className="grow" style={{ minWidth: 0 }}>
          <p className="checkin-rumbi__headline">{review.headline}</p>
          <ul className="checkin-rumbi__lines">
            {review.lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      </div>
      <Facts facts={checkin} />
      <p className="t-small t-muted" style={{ margin: 0 }}>
        Sueño: {SCORE_LABELS.sleep[checkin.sleep - 1]} · Energía: {SCORE_LABELS.energy[checkin.energy - 1]} · Estrés: {SCORE_LABELS.stress[checkin.stress - 1]}
        {checkin.note ? ` · «${checkin.note}»` : ''}
      </p>
      <div>
        <Button size="sm" variant="ghost" icon={<Pencil />} onClick={onEdit}>
          Editar la revisión
        </Button>
      </div>
    </div>
  );
}
