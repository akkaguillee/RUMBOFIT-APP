import { useMemo, useState } from 'react';
import { muscleDef, type BodyView, type MuscleId } from '@/domain/training/anatomy';
import { NEGLECTED_DAYS, type Neglected, type Recovering } from '@/domain/training/recovery';
import type { BodyFigure } from '@/domain/types';
import { Segmented } from '@/ui/Segmented';
import { BodyMap, type RegionTone } from './BodyMap';
import './bodymap.css';

const VIEWS: { value: BodyView; label: string }[] = [
  { value: 'front', label: 'Frente' },
  { value: 'back', label: 'Espalda' },
];

export type StateMapData = { mode: 'recovery'; list: Recovering[] } | { mode: 'neglected'; list: Neglected[] };

const levelOf = (x: number): RegionTone['fill'] => (x > 0.66 ? 'l3' : x > 0.33 ? 'l2' : 'l1');

/**
 * The muscle map in two more modes: what is still recovering from recent
 * sessions (brighter = trained more recently) and what has not been trained
 * for a while (brighter = longer ago).
 */
export function StateMap({ figure, data }: { figure: BodyFigure; data: StateMapData }) {
  const [view, setView] = useState<BodyView>('front');
  const [selected, setSelected] = useState<MuscleId | null>(null);

  const tones = useMemo(() => {
    const out: Partial<Record<MuscleId, RegionTone>> = {};
    if (data.mode === 'recovery') for (const r of data.list) out[r.id] = { fill: levelOf(r.remaining), pending: null };
    else for (const n of data.list) out[n.id] = { fill: n.days === null || n.days >= 21 ? 'l3' : n.days >= 14 ? 'l2' : 'l1', pending: null };
    return out;
  }, [data]);

  const line = (id: MuscleId): string => {
    const name = muscleDef(id).label;
    if (data.mode === 'recovery') {
      const r = data.list.find((x) => x.id === id);
      return r ? `${name}: se recupera, unas ${r.hoursLeft} h más` : `${name}: listo para entrenar`;
    }
    const n = data.list.find((x) => x.id === id);
    return n ? `${name}: ${n.days === null ? 'sin entrenar en tu historial' : `${n.days} días sin entrenar`}` : `${name}: entrenado hace menos de ${NEGLECTED_DAYS} días`;
  };

  const figs = (['front', 'back'] as const).map((v) => (
    <figure key={v} className={`mmap__fig mmap__fig--${v}`}>
      <BodyMap figure={figure} view={v} tones={tones} selected={selected} onSelect={(id) => setSelected((s) => (s === id ? null : id))} describe={line} />
      <figcaption className="mmap__cap">{v === 'front' ? 'Frente' : 'Espalda'}</figcaption>
    </figure>
  ));

  const empty = data.list.length === 0;
  return (
    <div className="mmap" data-view={view} data-mode="week">
      <div className="mmap__body">
        <div className="mmap__figs">{figs}</div>
        <div className="mmap__side">
          <div className="mmap__toggle">
            <Segmented label="Vista del cuerpo" options={VIEWS} value={view} onChange={setView} block />
          </div>
          <div className="mmap__panel" aria-live="polite">
            {selected ? (
              <p className="t-body">{line(selected)}</p>
            ) : empty ? (
              <p className="t-small">
                {data.mode === 'recovery'
                  ? 'Nada se está recuperando ahora: todos tus músculos están listos para entrenar.'
                  : `Has entrenado todos los grupos en los últimos ${NEGLECTED_DAYS} días. ¡Buen equilibrio!`}
              </p>
            ) : (
              <ul className="state-list">
                {data.mode === 'recovery'
                  ? data.list.map((r) => (
                      <li key={r.id}>
                        <button type="button" className="link-btn" onClick={() => setSelected(r.id)}>
                          {muscleDef(r.id).label}
                        </button>
                        <span className="t-small t-muted">≈ {r.hoursLeft} h</span>
                      </li>
                    ))
                  : data.list.map((n) => (
                      <li key={n.id}>
                        <button type="button" className="link-btn" onClick={() => setSelected(n.id)}>
                          {muscleDef(n.id).label}
                        </button>
                        <span className="t-small t-muted">{n.days === null ? 'nunca' : `${n.days} días`}</span>
                      </li>
                    ))}
              </ul>
            )}
            <p className="mmap__hint">
              {data.mode === 'recovery'
                ? 'Estimación orientativa según cuánto trabajaste cada músculo (36–72 h). Escucha a tu cuerpo.'
                : `Músculos sin trabajo directo ni de apoyo en ${NEGLECTED_DAYS} días o más.`}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
