import { Ruler, Target, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useMeasurements, useSetting } from '@/db/hooks';
import { deleteMeasurement, MEASURE_GOALS_KEY, saveMeasurement, setMeasureGoal, type MeasureGoals } from '@/db/repos/body';
import { MEASURES, measureDef, seriesOf, summarize, waistToHeight, type MeasureKey } from '@/domain/body/measurements';
import { formatDate, todayKey } from '@/domain/dates';
import type { Profile } from '@/domain/types';
import { CM_PER_IN, formatNumber, formatSigned, parseDecimal } from '@/domain/units';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { NumberField, TextField } from '@/ui/Field';
import { GlassCard } from '@/ui/GlassCard';
import { toast, toastError } from '@/ui/toast';
import { BarChart } from '../shared/BarChart';

/**
 * Progresos › Medidas: tape measurements (and a body-fat value the person
 * already has), a chart per measure with an optional goal, and the
 * waist-to-height ratio as an orientative reference.
 */
export function MeasurementsPanel({ profile }: { profile: Profile }) {
  const entries = useMeasurements();
  const [goals] = useSetting<MeasureGoals>(MEASURE_GOALS_KEY, {});
  const imperial = profile.units === 'imperial';
  const toShow = (key: MeasureKey, v: number) => (measureDef(key).unit === 'cm' && imperial ? v / CM_PER_IN : v);
  const fromShow = (key: MeasureKey, v: number) => (measureDef(key).unit === 'cm' && imperial ? v * CM_PER_IN : v);
  const unitOf = (key: MeasureKey) => (measureDef(key).unit === 'cm' ? (imperial ? 'in' : 'cm') : '%');

  const [date, setDate] = useState(todayKey());
  const [form, setForm] = useState<Partial<Record<MeasureKey, string>>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<MeasureKey>('waistCm');
  const [goalText, setGoalText] = useState<string | null>(null);
  const [removing, setRemoving] = useState<number | null>(null);

  const points = useMemo(() => seriesOf(entries ?? [], selected), [entries, selected]);
  const summary = summarize(points, goals?.[selected]);
  const latestWaist = seriesOf(entries ?? [], 'waistCm').at(-1);
  const whtr = latestWaist && profile.heightCm ? waistToHeight(latestWaist.value, profile.heightCm) : null;
  const def = measureDef(selected);
  const fmt = (v: number) => `${formatNumber(toShow(selected, v), 1)} ${unitOf(selected)}`;

  const save = async () => {
    setBusy(true);
    try {
      const values: Partial<Record<MeasureKey, number | null>> = {};
      for (const m of MEASURES) {
        const raw = form[m.key]?.trim();
        if (!raw) continue;
        const n = parseDecimal(raw);
        if (n === null) throw new Error(`${m.label}: escribe un número.`);
        values[m.key] = fromShow(m.key, n);
      }
      await saveMeasurement({ date, note, ...values });
      setForm({});
      setNote('');
      toast('Medidas guardadas', { tone: 'success' });
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="vstack">
      <GlassCard aria-labelledby="mz-log">
        <h2 id="mz-log" className="card__title">
          <Ruler aria-hidden="true" /> Registrar medidas
        </h2>
        <p className="t-small t-muted measure-intro">Rellena solo las que quieras. Mide siempre a la misma hora, mejor por la mañana y antes de comer.</p>
        <div className="measure-form">
          <TextField label="Fecha" type="date" value={date} max={todayKey()} onChange={(e) => setDate(e.target.value)} />
          {MEASURES.map((m) => (
            <NumberField
              key={m.key}
              label={m.label}
              suffix={unitOf(m.key)}
              value={form[m.key] ?? ''}
              onChange={(e) => setForm((f) => ({ ...f, [m.key]: e.target.value }))}
              hint={m.how}
            />
          ))}
        </div>
        <TextField label="Nota (opcional)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        <div className="measure-actions">
          <Button onClick={save} loading={busy} disabled={!Object.values(form).some((v) => v?.trim())}>
            Guardar medidas
          </Button>
        </div>
      </GlassCard>

      <GlassCard aria-labelledby="mz-chart">
        <h2 id="mz-chart" className="card__title">
          <Target aria-hidden="true" /> Tu evolución
        </h2>
        <div className="chip-row chip-row--wrap measure-chips" role="radiogroup" aria-label="Medida">
          {MEASURES.map((m) => (
            <button key={m.key} type="button" role="radio" aria-checked={selected === m.key} className="chip" onClick={() => setSelected(m.key)}>
              {m.label}
            </button>
          ))}
        </div>
        {summary ? (
          <>
            <div className="measure-stats">
              <div className="stat">
                <span className="stat__label">Última</span>
                <span className="stat__value">{fmt(summary.latest.value)}</span>
                <span className="t-small t-muted">{formatDate.long(summary.latest.date)}</span>
              </div>
              {points.length > 1 && (
                <div className="stat">
                  <span className="stat__label">Desde el principio</span>
                  <span className="stat__value">{formatSigned(toShow(selected, summary.sinceFirst), 1, ` ${unitOf(selected)}`)}</span>
                  <span className="t-small t-muted">desde el {formatDate.long(summary.first.date)}</span>
                </div>
              )}
              {summary.toGoal !== undefined && (
                <div className="stat">
                  <span className="stat__label">Objetivo</span>
                  <span className="stat__value">{fmt(goals![selected]!)}</span>
                  <span className="t-small t-muted">{summary.toGoal === 0 ? '¡Conseguido!' : `Faltan ${formatNumber(Math.abs(toShow(selected, summary.toGoal)), 1)} ${unitOf(selected)}`}</span>
                </div>
              )}
            </div>
            {points.length > 1 && (
              <BarChart
                key={selected}
                bars={points.slice(-12).map((p) => ({ key: p.date, label: formatDate.dayMonth(p.date), long: `${formatDate.long(p.date)} · ${fmt(p.value)}`, value: toShow(selected, p.value) }))}
                color="var(--series-weight)"
                goal={goals?.[selected] !== undefined ? toShow(selected, goals[selected]!) : undefined}
                format={(v) => `${formatNumber(v, 1)} ${unitOf(selected)}`}
                title={`${def.label} por fecha`}
              />
            )}
          </>
        ) : (
          <p className="t-small t-muted">Aún no hay registros de {def.label.toLowerCase()}.</p>
        )}
        {goalText === null ? (
          <button type="button" className="link-btn" onClick={() => setGoalText(goals?.[selected] !== undefined ? formatNumber(toShow(selected, goals[selected]!), 1) : '')}>
            {goals?.[selected] !== undefined ? 'Cambiar el objetivo' : `Poner un objetivo de ${def.label.toLowerCase()}`}
          </button>
        ) : (
          <div className="measure-goal">
            <NumberField label={`Objetivo de ${def.label.toLowerCase()}`} suffix={unitOf(selected)} value={goalText} onChange={(e) => setGoalText(e.target.value)} data-autofocus />
            <div className="measure-goal__actions">
              <Button
                size="sm"
                onClick={async () => {
                  try {
                    const n = goalText.trim() ? parseDecimal(goalText) : null;
                    await setMeasureGoal(selected, n === null ? null : fromShow(selected, n));
                    setGoalText(null);
                  } catch (e) {
                    toastError(e);
                  }
                }}
              >
                Guardar
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setGoalText(null)}>
                Cancelar
              </Button>
            </div>
          </div>
        )}
      </GlassCard>

      {whtr !== null && (
        <GlassCard aria-labelledby="mz-whtr">
          <h2 id="mz-whtr" className="card__title">
            Cintura y altura
          </h2>
          <p className="measure-whtr">
            <span className="measure-whtr__value">{formatNumber(whtr, 2)}</span>
            <span className="t-small">
              Tu cintura es el {formatNumber(whtr * 100, 0)} % de tu altura. Como referencia orientativa, mantenerla por debajo de la mitad (0,5) se asocia a un
              menor riesgo cardiometabólico. No es un diagnóstico.
            </span>
          </p>
        </GlassCard>
      )}

      {!!entries?.length && (
        <GlassCard aria-labelledby="mz-hist">
          <h2 id="mz-hist" className="card__title">
            Historial
          </h2>
          <ul className="list">
            {[...entries].reverse().map((en) => (
              <li key={en.id} className="list-row measure-row">
                <span className="grow">
                  <span className="list-row__title">{formatDate.long(en.date)}</span>
                  <span className="t-small t-muted">
                    {MEASURES.filter((m) => typeof en[m.key] === 'number')
                      .map((m) => `${m.label} ${formatNumber(toShow(m.key, en[m.key]!), 1)} ${unitOf(m.key)}`)
                      .join(' · ')}
                    {en.note ? ` · ${en.note}` : ''}
                  </span>
                </span>
                <button type="button" className="icon-btn" aria-label={`Eliminar las medidas del ${formatDate.long(en.date)}`} onClick={() => setRemoving(en.id!)}>
                  <Trash2 aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </GlassCard>
      )}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="¿Eliminar estas medidas?"
        message="Se borrarán las medidas de ese día."
        onConfirm={async () => {
          await deleteMeasurement(removing!);
          toast('Medidas eliminadas');
        }}
      />
    </div>
  );
}
