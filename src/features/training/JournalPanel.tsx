import { useLiveQuery } from 'dexie-react-hooks';
import { BookOpen, CalendarCheck, NotebookPen, Pencil, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { db } from '@/db/db';
import { useCheckins, useCompletedWorkouts, useExerciseLibrary } from '@/db/hooks';
import { editCompletedWorkout } from '@/db/repos/training';
import { SCORE_LABELS, reviewWeekFor } from '@/domain/checkin';
import { addDays, formatDate, formatMinutes } from '@/domain/dates';
import { buildJournal } from '@/domain/journal';
import type { Workout } from '@/domain/types';
import { Button } from '@/ui/Button';
import { EmptyState } from '@/ui/EmptyState';
import { TextAreaField, TextField } from '@/ui/Field';
import { GlassCard } from '@/ui/GlassCard';
import { toast, toastError } from '@/ui/toast';
import { useToday } from '@/ui/useToday';

const PAGE = 8;

/** Entreno › Diario: sessions with their notes, day notes and weekly reviews, week by week. */
export function JournalPanel() {
  const workouts = useCompletedWorkouts();
  const checkins = useCheckins();
  const notes = useLiveQuery(() => db.notes.toArray(), []);
  const { resolve } = useExerciseLibrary();
  const today = useToday();
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const nameOf = (id: string) => resolve(id)?.name ?? 'Ejercicio';
  const weeks = useMemo(() => (workouts && checkins && notes ? buildJournal(workouts, notes, checkins, (id) => resolve(id)?.name ?? 'Ejercicio', query) : null), [workouts, checkins, notes, resolve, query]);
  if (!weeks) return null;
  const reviewWeek = reviewWeekFor(today);
  const empty = !query && !weeks.length;

  return (
    <div className="vstack">
      <GlassCard>
        <div className="card__head" style={{ marginBottom: 8 }}>
          <h2 className="card__title">
            <BookOpen aria-hidden="true" /> Tu diario
          </h2>
        </div>
        <p className="t-small" style={{ marginTop: 0 }}>
          Cada sesión con su nota, las notas de los ejercicios, las del calendario y tu revisión semanal, semana a semana. Todo se queda en tu dispositivo.
        </p>
        {!empty && (
          <TextField
            label="Buscar en el diario"
            hideLabel
            type="search"
            placeholder="Busca: rodilla, récord, sueño…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setShown(PAGE);
            }}
            suffix={<Search aria-hidden="true" style={{ width: 18 }} />}
          />
        )}
      </GlassCard>

      {empty ? (
        <GlassCard>
          <EmptyState icon={<NotebookPen />} title="Tu diario empieza con tu primer entreno" text="Al terminar una sesión puedes dejar una nota: sensaciones, molestias, qué ajustar. Aquí las tendrás todas." />
        </GlassCard>
      ) : !weeks.length ? (
        <GlassCard>
          <p className="t-small t-muted" style={{ margin: 0 }}>
            Nada en el diario menciona «{query}».
          </p>
        </GlassCard>
      ) : (
        <>
          {weeks.slice(0, shown).map((w) => (
            <GlassCard key={w.week} className="journal-week" aria-label={`Semana del ${formatDate.dayMonth(w.week)}`}>
              <div className="journal-week__head">
                <h3 className="journal-week__title">
                  Semana del {formatDate.dayMonth(w.week)} al {formatDate.dayMonth(addDays(w.week, 6))}
                </h3>
                {!w.checkin && w.week === reviewWeek && !query && (
                  <Link to="/progresos?tab=semana" className="link-btn">
                    <CalendarCheck aria-hidden="true" /> Revisión semanal
                  </Link>
                )}
              </div>
              {w.checkin && (
                <div className="journal-checkin">
                  <span className="journal-checkin__scores">
                    Sueño: {SCORE_LABELS.sleep[w.checkin.sleep - 1]} · Energía: {SCORE_LABELS.energy[w.checkin.energy - 1]} · Estrés: {SCORE_LABELS.stress[w.checkin.stress - 1]}
                  </span>
                  {w.checkin.note && <p className="journal-quote">«{w.checkin.note}»</p>}
                </div>
              )}
              <ol className="journal-days">
                {w.days.map((d) => (
                  <li key={d.date} className="journal-day">
                    <p className="journal-day__date">{formatDate.header(d.date)}</p>
                    {d.sessions.map((s) => (
                      <SessionEntry key={s.id} workout={s} nameOf={nameOf} />
                    ))}
                    {d.note && (
                      <p className="journal-daynote">
                        <span>Nota del día:</span> {d.note.text}
                      </p>
                    )}
                  </li>
                ))}
              </ol>
            </GlassCard>
          ))}
          {weeks.length > shown && (
            <Button variant="secondary" onClick={() => setShown((n) => n + PAGE)}>
              Ver semanas anteriores
            </Button>
          )}
        </>
      )}
    </div>
  );
}

function SessionEntry({ workout, nameOf }: { workout: Workout; nameOf: (id: string) => string }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(workout.notes ?? '');
  const [busy, setBusy] = useState(false);
  const exerciseNotes = workout.exercises.filter((e) => e.notes?.trim());
  return (
    <div className="journal-session">
      <div className="journal-session__head">
        <span className="journal-session__name">{workout.name}</span>
        <span className="journal-session__meta">
          {formatMinutes(workout.durationSec)}
          {workout.rpe ? ` · esfuerzo ${workout.rpe}/10` : ''}
        </span>
      </div>
      {editing ? (
        <div className="vstack" style={{ gap: 8 }}>
          <TextAreaField
            label="Nota de la sesión"
            rows={3}
            maxLength={500}
            value={text}
            placeholder="Sensaciones, molestias, qué ajustar la próxima vez…"
            onChange={(e) => setText(e.target.value)}
            autoFocus
          />
          <div className="hstack" style={{ gap: 8 }}>
            <Button
              size="sm"
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await editCompletedWorkout(workout.id!, { name: workout.name, date: workout.date, notes: text.trim() || undefined, rpe: workout.rpe });
                  setEditing(false);
                  toast('Nota guardada', { tone: 'success' });
                } catch (e) {
                  toastError(e);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Guardar
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setText(workout.notes ?? '');
                setEditing(false);
              }}
            >
              Cancelar
            </Button>
          </div>
        </div>
      ) : workout.notes ? (
        <button type="button" className="journal-quote journal-quote--edit" onClick={() => setEditing(true)} aria-label={`Editar la nota de ${workout.name}`}>
          «{workout.notes}» <Pencil aria-hidden="true" />
        </button>
      ) : (
        <button type="button" className="link-btn journal-add" onClick={() => setEditing(true)}>
          <NotebookPen aria-hidden="true" /> Añadir nota
        </button>
      )}
      {exerciseNotes.length > 0 && (
        <ul className="journal-exnotes">
          {exerciseNotes.map((e) => (
            <li key={e.uid}>
              <b>{nameOf(e.exerciseId)}:</b> {e.notes}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
