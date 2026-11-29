import { Layers, Play } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useCompletedWorkouts, useSetting } from '@/db/hooks';
import { ACTIVE_PLAN_KEY, type ActivePlan } from '@/db/repos/plan';
import { endBlock, setTrainingMaxes, startBlock } from '@/db/repos/blocks';
import {
  BLOCK_KEY,
  BLOCK_PROGRAMS,
  BLOCK_WEEKS,
  WENDLER_LIFTS,
  WENDLER_WEEKS,
  blockWeek,
  blockWeekLabel,
  normalizeBlock,
  suggestedMax,
  trainingMax,
  type BlockProgramId,
} from '@/domain/plan/blocks';
import { exerciseRecords } from '@/domain/training/stats';
import { formatNumber, parseDecimal } from '@/domain/units';
import { Button } from '@/ui/Button';
import { ConfirmDialog } from '@/ui/ConfirmDialog';
import { TextField } from '@/ui/Field';
import { GlassCard } from '@/ui/GlassCard';
import { Sheet } from '@/ui/Sheet';
import { Switch } from '@/ui/Switch';
import { cheer } from '@/ui/cheer';
import { toast, toastError } from '@/ui/toast';
import { useToday } from '@/ui/useToday';

const kg = (n: number) => `${formatNumber(n, n % 1 ? 1 : 0)} kg`;

/** Programmes in four-week blocks: start one, see where you are, adjust the maxes or end it. */
export function BlocksCard() {
  const [raw] = useSetting<unknown>(BLOCK_KEY, null);
  const block = normalizeBlock(raw);
  const today = useToday();
  const week = block ? blockWeek(block, today) : null;
  const [starting, setStarting] = useState<BlockProgramId | null>(null);
  const [maxesOpen, setMaxesOpen] = useState(false);
  const [ending, setEnding] = useState(false);

  return (
    <GlassCard aria-labelledby="blocks-title" className="blocks-card">
      <div className="card__head">
        <h2 id="blocks-title" className="card__title">
          <Layers aria-hidden="true" /> Programas por bloques
        </h2>
      </div>

      {block && week ? (
        <div className="vstack" style={{ gap: 14 }}>
          <div>
            <p className="blocks-card__name">{block.name}</p>
            <p className="t-small t-muted" style={{ margin: '2px 0 0' }}>
              {blockWeekLabel(block, week)}
            </p>
          </div>
          <ol className="block-weeks" aria-label="Semanas del ciclo">
            {Array.from({ length: BLOCK_WEEKS }, (_, i) => (
              <li key={i} data-state={i < week.index ? 'done' : i === week.index ? 'now' : 'next'} data-deload={i === BLOCK_WEEKS - 1}>
                <span className="block-weeks__bar" aria-hidden="true" />
                <span className="block-weeks__label">{block.programId === 'wendler' ? WENDLER_WEEKS[i]!.label : i === BLOCK_WEEKS - 1 ? 'Descarga' : `Semana ${i + 1}`}</span>
                <span className="sr-only">{i === week.index ? ' (esta semana)' : ''}</span>
              </li>
            ))}
          </ol>
          {block.programId === 'wendler' && (
            <ul className="block-maxes">
              {WENDLER_LIFTS.map((l) => {
                const tm = trainingMax(block, l.exerciseId, week.cycle);
                return (
                  <li key={l.exerciseId}>
                    <span>{l.name}</span>
                    <b className="t-num">{tm ? kg(tm) : '—'}</b>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="t-small t-muted" style={{ margin: 0 }}>
            {week.deload
              ? 'Semana de descarga: menos series y menos carga para recuperar. Ya se aplica sola al empezar cada rutina.'
              : block.programId === 'wendler'
                ? 'Las cargas del levantamiento principal se ponen solas al empezar cada rutina. Tu máximo de trabajo sube en cada ciclo.'
                : 'Esta semana, la progresión de siempre. La cuarta, descarga automática.'}
          </p>
          <div className="hstack" style={{ gap: 8, flexWrap: 'wrap' }}>
            {block.programId === 'wendler' && (
              <Button size="sm" variant="secondary" onClick={() => setMaxesOpen(true)}>
                Ajustar máximos
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setEnding(true)}>
              Terminar programa
            </Button>
          </div>
        </div>
      ) : block ? (
        <p className="t-small">El bloque empieza el lunes.</p>
      ) : (
        <div className="vstack" style={{ gap: 12 }}>
          <p className="t-small" style={{ margin: 0 }}>
            Ciclos de cuatro semanas: tres para progresar y una de descarga para recuperar. Las rutinas y la semana se crean solas.
          </p>
          <div className="block-programs">
            {BLOCK_PROGRAMS.map((p) => (
              <div key={p.id} className="block-program">
                <div className="grow" style={{ minWidth: 0 }}>
                  <p className="block-program__title">{p.title}</p>
                  <p className="block-program__sub">{p.sub}</p>
                  <p className="block-program__text">{p.detail}</p>
                </div>
                <Button size="sm" icon={<Play />} onClick={() => setStarting(p.id)} aria-label={`Empezar ${p.title}`}>
                  Empezar
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      <StartBlockSheet programId={starting} onClose={() => setStarting(null)} />
      {block && week && (
        <MaxesSheet
          open={maxesOpen}
          onClose={() => setMaxesOpen(false)}
          initial={Object.fromEntries(WENDLER_LIFTS.map((l) => [l.exerciseId, trainingMax(block, l.exerciseId, week.cycle) ?? 0]))}
          onSave={async (tm) => {
            await setTrainingMaxes(tm, week.cycle);
            toast('Máximos actualizados');
          }}
        />
      )}
      <ConfirmDialog
        open={ending}
        onClose={() => setEnding(false)}
        title="¿Terminar el programa?"
        message="Las rutinas se quedan en Plantillas y en tu semana con la progresión de siempre. Tus entrenamientos no se tocan."
        confirmLabel="Terminar"
        tone="primary"
        onConfirm={async () => {
          await endBlock();
          toast('Programa terminado. ¡Buen trabajo!', { tone: 'info' });
        }}
      />
    </GlassCard>
  );
}

/** The four training maxes, with a suggestion from the person's own records. */
function MaxFields({ values, onChange, hints }: { values: Record<string, string>; onChange: (v: Record<string, string>) => void; hints: Record<string, string> }) {
  return (
    <div className="block-max-fields">
      {WENDLER_LIFTS.map((l) => (
        <TextField
          key={l.exerciseId}
          label={l.name}
          inputMode="decimal"
          suffix="kg"
          value={values[l.exerciseId] ?? ''}
          hint={hints[l.exerciseId]}
          onChange={(e) => onChange({ ...values, [l.exerciseId]: e.target.value.replace(/[^\d.,]/g, '') })}
        />
      ))}
    </div>
  );
}

const parsed = (values: Record<string, string>) => Object.fromEntries(WENDLER_LIFTS.map((l) => [l.exerciseId, parseDecimal(values[l.exerciseId] ?? '') ?? 0]));
const text = (n: number) => (n ? formatNumber(n, n % 1 ? 1 : 0) : '');

function StartBlockSheet({ programId, onClose }: { programId: BlockProgramId | null; onClose: () => void }) {
  const program = BLOCK_PROGRAMS.find((p) => p.id === programId);
  const workouts = useCompletedWorkouts();
  const [active] = useSetting<ActivePlan | null>(ACTIVE_PLAN_KEY, null);
  const [replace, setReplace] = useState(true);
  const [busy, setBusy] = useState(false);
  const suggestions = useMemo(() => {
    const out: Record<string, number> = {};
    for (const l of WENDLER_LIFTS) {
      const est = exerciseRecords(workouts ?? [], l.exerciseId).est1RM?.value;
      if (est) out[l.exerciseId] = suggestedMax(est);
    }
    return out;
  }, [workouts]);
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const shown = values ?? Object.fromEntries(WENDLER_LIFTS.map((l) => [l.exerciseId, text(suggestions[l.exerciseId] ?? 0)]));
  // A suggestion only where the person's records give one.
  const hints = Object.fromEntries(WENDLER_LIFTS.flatMap((l) => (suggestions[l.exerciseId] ? [[l.exerciseId, `Sugerido: ${kg(suggestions[l.exerciseId]!)} (90 % de tu 1RM estimado)`]] : [])));
  const anySuggestion = Object.keys(hints).length > 0;
  const close = () => {
    setValues(null);
    onClose();
  };
  const go = async () => {
    if (!program) return;
    setBusy(true);
    try {
      await startBlock(program.id, { tm: parsed(shown), replacePrevious: replace && !!active });
      cheer();
      toast(program.id === 'wendler' ? '¡Bloque en marcha! Semana 1: 5/5/5+' : '¡Bloque en marcha! Semana 1 de 4', { tone: 'success' });
      close();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={!!program}
      onClose={close}
      locked={busy}
      title={program ? `Empezar ${program.title}` : ''}
      description={program?.detail}
      footer={
        <Button block loading={busy} icon={<Play />} onClick={() => void go()}>
          Empezar el bloque
        </Button>
      }
    >
      <div className="vstack" style={{ gap: 16 }}>
        {program?.id === 'wendler' && (
          <>
            <p className="t-small" style={{ margin: 0 }}>
              Tu <b>máximo de trabajo</b> es el 90 % de lo más que levantarías una vez. De él salen todas las cargas del bloque.
              {!anySuggestion && ' Si no lo sabes, pon un peso que muevas 3–5 veces con buena técnica.'}
            </p>
            <MaxFields values={shown} onChange={setValues} hints={hints} />
          </>
        )}
        <p className="t-small t-muted" style={{ margin: 0 }}>
          Se crean {program?.id === 'wendler' ? 'cuatro rutinas' : 'tres rutinas'} en Plantillas y se ponen en tu semana. Empieza esta semana; podrás deshacerlo desde Plan.
        </p>
        {active && (
          <div className="block-option">
            <div className="grow">
              <p className="block-option__title">Sustituir «{active.name}»</p>
              <p className="block-option__text">Quita las rutinas de tu plan anterior. Tus entrenamientos registrados no se tocan.</p>
            </div>
            <Switch checked={replace} onChange={setReplace} label={`Sustituir ${active.name}`} />
          </div>
        )}
      </div>
    </Sheet>
  );
}

function MaxesSheet({ open, onClose, initial, onSave }: { open: boolean; onClose: () => void; initial: Record<string, number>; onSave: (tm: Record<string, number>) => Promise<void> }) {
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const shown = values ?? Object.fromEntries(Object.entries(initial).map(([k, v]) => [k, text(v)]));
  const close = () => {
    setValues(null);
    onClose();
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      title="Máximos de trabajo"
      description="Para este ciclo. Después siguen subiendo solos: +2,5 kg en los press y +5 kg en sentadilla y peso muerto."
      footer={
        <Button
          block
          onClick={async () => {
            const tm = parsed(shown);
            if (Object.values(tm).some((v) => !(v > 0))) {
              toast('Indica los cuatro máximos', { tone: 'error' });
              return;
            }
            try {
              await onSave(tm);
              close();
            } catch (e) {
              toastError(e);
            }
          }}
        >
          Guardar
        </Button>
      }
    >
      <MaxFields values={shown} onChange={setValues} hints={{}} />
    </Sheet>
  );
}
