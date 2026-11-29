import { Scale } from 'lucide-react';
import { useMemo } from 'react';
import { LEVELS, liftBalance, liftLevels } from '@/domain/training/strength';
import type { Profile, Workout } from '@/domain/types';
import { formatNumber } from '@/domain/units';
import { GlassCard } from '@/ui/GlassCard';

const kg = (n: number) => `${formatNumber(n, n % 1 ? 1 : 0)} kg`;

/** Strength level of each main lift and how balanced they are, from the person's own records. */
export function StrengthCard({ workouts, bodyKg, profile }: { workouts: readonly Workout[]; bodyKg?: number; profile: Profile }) {
  const levels = useMemo(() => liftLevels(workouts, bodyKg, profile.sex), [workouts, bodyKg, profile.sex]);
  const balance = useMemo(() => liftBalance(levels), [levels]);
  const sexKnown = profile.sex === 'male' || profile.sex === 'female';

  return (
    <GlassCard aria-labelledby="st-strength" className="strength-card">
      <h3 id="st-strength" className="card__title" style={{ marginBottom: 4 }}>
        <Scale aria-hidden="true" /> Niveles de fuerza
      </h3>
      {!bodyKg ? (
        <p className="t-small t-muted">Registra tu peso en Progreso para comparar tu fuerza con tu peso corporal.</p>
      ) : !levels.length ? (
        <p className="t-small t-muted">Registra sentadilla, press banca, peso muerto, press militar o remo con barra (peso y repeticiones) para ver tu nivel.</p>
      ) : (
        <>
          {!sexKnown && <p className="t-small t-muted">Indica tu sexo en Perfil para ver el nivel de cada levantamiento; mientras, ves cuánto mueves respecto a tu peso.</p>}
          <ul className="strength-list">
            {levels.map((l) => {
              const reached = l.level ? LEVELS.indexOf(l.level) + 1 : 0;
              return (
                <li key={l.exerciseId} className="strength-row">
                  <div className="strength-row__head">
                    <span className="strength-row__name">{l.name}</span>
                    {sexKnown && <span className="strength-badge" data-level={reached}>{l.level ?? 'Empezando'}</span>}
                  </div>
                  {sexKnown && (
                    <div className="strength-bar" role="img" aria-label={`${l.level ?? 'Empezando'}${l.next ? `; un ${Math.round(l.progress * 100)} % del camino a ${l.next.level}` : ''}`}>
                      {LEVELS.map((lv, i) => (
                        <span key={lv} className="strength-bar__seg" data-state={i < reached ? 'done' : i === reached ? 'now' : 'next'}>
                          {i === reached && <span className="strength-bar__fill" style={{ width: `${Math.round(l.progress * 100)}%` }} />}
                        </span>
                      ))}
                    </div>
                  )}
                  <p className="strength-row__meta">
                    1RM estimado <b>{kg(Math.round(l.oneRepMax * 2) / 2)}</b> · {formatNumber(l.ratio, 2)} × tu peso
                    {sexKnown && l.next ? ` · te faltan ${kg(l.next.kg)} para ${l.next.level}` : ''}
                  </p>
                </li>
              );
            })}
          </ul>
          {balance && (
            <div className="strength-balance">
              <p className="strength-balance__title">Equilibrio entre levantamientos</p>
              <ul className="strength-balance__list">
                {balance.items.map((b) => {
                  const pct = Math.round((b.score - 1) * 100);
                  const off = Math.max(-30, Math.min(30, pct));
                  return (
                    <li key={b.exerciseId}>
                      <span className="truncate">{b.name}</span>
                      <span className="strength-balance__track" aria-hidden="true">
                        <span className="strength-balance__mid" />
                        <span
                          className="strength-balance__fill"
                          data-weak={balance.weakest?.exerciseId === b.exerciseId}
                          style={off >= 0 ? { left: '50%', width: `${(off / 30) * 50}%` } : { right: '50%', width: `${(-off / 30) * 50}%` }}
                        />
                      </span>
                      <span className="t-num strength-balance__pct">{Math.abs(pct) < 5 ? 'en línea' : `${pct > 0 ? '+' : '−'}${Math.abs(pct)} %`}</span>
                    </li>
                  );
                })}
              </ul>
              <p className="t-small" style={{ margin: '8px 0 0' }}>
                {balance.note}
              </p>
            </div>
          )}
          <p className="t-small t-muted" style={{ marginTop: 10 }}>
            Niveles orientativos de estándares de fuerza habituales (1RM ÷ peso corporal, con tu último pesaje: {kg(bodyKg)}). El 1RM es una estimación con la fórmula de Epley a partir de
            tus series; no se ha medido.
          </p>
        </>
      )}
    </GlassCard>
  );
}
