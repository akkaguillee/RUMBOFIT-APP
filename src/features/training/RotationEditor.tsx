import { ArrowDown, ArrowUp, Plus, RotateCw, X } from 'lucide-react';
import { useState } from 'react';
import { saveSchedule } from '@/db/repos/schedule';
import { nextInRotation, type PlanSchedule } from '@/domain/plan/schedule';
import type { Workout, WorkoutTemplate } from '@/domain/types';
import { IconButton } from '@/ui/Button';
import { SelectField } from '@/ui/Field';
import { toastError } from '@/ui/toast';

/**
 * Rotation: routines in order (A, B, C…). The next one is whichever follows
 * the last one trained, whatever the day, so a missed day never breaks the plan.
 */
export function RotationEditor({ schedule, templates, history }: { schedule: PlanSchedule; templates: WorkoutTemplate[]; history: Workout[] }) {
  const [adding, setAdding] = useState('');
  const list = schedule.rotation.map((id) => templates.find((t) => t.id === id)).filter((t): t is WorkoutTemplate => !!t);
  const next = nextInRotation(
    list.map((t) => t.id!),
    history,
  );
  const save = (rotation: number[]) => saveSchedule({ ...schedule, rotation }).catch(toastError);
  const ids = list.map((t) => t.id!);
  const move = (i: number, d: number) => {
    const arr = [...ids];
    const [it] = arr.splice(i, 1);
    arr.splice(i + d, 0, it!);
    void save(arr);
  };
  const free = templates.filter((t) => !ids.includes(t.id!));

  return (
    <div className="vstack rotation">
      <p className="t-small t-muted">Toca cada rutina en orden. Si un día no entrenas, la siguiente te espera: la rotación no se rompe.</p>
      {list.length === 0 ? (
        <p className="t-small">Añade tus rutinas en el orden en que quieres hacerlas.</p>
      ) : (
        <ol className="rotation__list">
          {list.map((t, i) => (
            <li key={t.id} className="rotation__item" data-next={t.id === next}>
              <span className="rotation__letter" aria-hidden="true">
                {String.fromCharCode(65 + i)}
              </span>
              <span className="grow">
                <span className="list-row__title">{t.name}</span>
                {t.id === next && (
                  <span className="rotation__next">
                    <RotateCw aria-hidden="true" /> Siguiente
                  </span>
                )}
              </span>
              <IconButton label={`Subir ${t.name}`} size="sm" onClick={() => move(i, -1)} disabled={i === 0}>
                <ArrowUp />
              </IconButton>
              <IconButton label={`Bajar ${t.name}`} size="sm" onClick={() => move(i, 1)} disabled={i === list.length - 1}>
                <ArrowDown />
              </IconButton>
              <IconButton label={`Quitar ${t.name} de la rotación`} size="sm" onClick={() => void save(ids.filter((x) => x !== t.id))}>
                <X />
              </IconButton>
            </li>
          ))}
        </ol>
      )}
      {free.length > 0 ? (
        <div className="rotation__add">
          <SelectField
            label="Añadir una rutina"
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            options={[{ value: '', label: 'Elige una plantilla…' }, ...free.map((t) => ({ value: String(t.id), label: t.name }))]}
          />
          <IconButton
            label="Añadir a la rotación"
            tone="accent"
            disabled={!adding}
            onClick={() => {
              void save([...ids, Number(adding)]);
              setAdding('');
            }}
          >
            <Plus />
          </IconButton>
        </div>
      ) : (
        templates.length === 0 && <p className="t-small t-muted">Primero crea tus rutinas en Plantillas o con el coach.</p>
      )}
    </div>
  );
}
