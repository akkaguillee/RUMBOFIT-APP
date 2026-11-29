import {
  Activity,
  ArrowLeft,
  Building2,
  Dumbbell,
  Flame,
  HeartPulse,
  Home,
  Layers,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trees,
  Trophy,
  Wand2,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useProfile } from '@/db/hooks';
import { giveCoachConsent, saveIntake, useCoachConsent, useIntake } from '@/db/repos/coach';
import { CATEGORIES, NEVER_SENT } from '@/domain/coach/payload';
import { KIT_OPTIONS, type Kit } from '@/domain/plan/equipment';
import {
  defaultDays,
  EXPERIENCE_OPTIONS,
  GOAL_OPTIONS,
  INTAKE_TEXT_MAX,
  intakeFromProfile,
  PLACE_OPTIONS,
  SESSION_LENGTHS,
  type PlanExperience,
  type PlanGoal,
  type PlanIntake,
  type TrainingPlace,
} from '@/domain/plan/intake';
import { MUSCLE_GROUPS } from '@/domain/training/catalog';
import type { MuscleGroup } from '@/domain/types';
import { Button, IconButton } from '@/ui/Button';
import { TextAreaField } from '@/ui/Field';
import { Loader } from '@/ui/Loader';
import { toast } from '@/ui/toast';
import { Mascot } from '../mascot/Mascot';
import type { MascotExpression } from '../mascot/expression';
import { ChipChoice, ChipToggleGroup, ChoiceList, DayPicker, Question } from '../onboarding/PrefControls';
import { createPlan, useAiAvailable } from './engine';
import './coach.css';

type Step = 'consent' | 'goal' | 'experience' | 'days' | 'length' | 'equipment' | 'focus' | 'limits' | 'extras';

const GOAL_ICONS: Record<PlanGoal, LucideIcon> = { strength: Trophy, muscle: Dumbbell, general: HeartPulse, fatloss: Flame, endurance: Activity };
const EXP_ICONS: Record<PlanExperience, LucideIcon> = { new: Sparkles, returning: RotateCcw, regular: Zap };
const PLACE_ICONS: Record<TrainingPlace, LucideIcon> = { gym: Building2, home: Home, outdoor: Trees, mixed: Layers };

const FOCUS: MuscleGroup[] = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads', 'hamstrings', 'glutes', 'calves', 'core'];

const FACE: Record<Step, MascotExpression> = {
  consent: 'neutral',
  goal: 'happy',
  experience: 'encouraging',
  days: 'thinking',
  length: 'thinking',
  equipment: 'encouraging',
  focus: 'happy',
  limits: 'concerned',
  extras: 'proud',
};

const sameDays = (a: number[], b: number[]) => a.length === b.length && a.every((d) => b.includes(d));

export default function IntakePage() {
  const profile = useProfile();
  const saved = useIntake();
  const consent = useCoachConsent();
  const ai = useAiAvailable();
  const [params] = useSearchParams();
  const editing = params.get('editar') === '1';
  const navigate = useNavigate();
  const [edited, setEdited] = useState<PlanIntake | null>(null);
  const [index, setIndexRaw] = useState(0);
  // Each question starts at the top: a long previous screen must not leave the next one under the header.
  const setIndex = (i: number) => {
    setIndexRaw(i);
    window.scrollTo({ top: 0 });
  };
  const [useAi, setUseAi] = useState(true);
  const [busy, setBusy] = useState(false);
  // First answers come from the saved questionnaire or the profile; edits take over from there.
  const initial = useMemo(
    () => (profile === undefined || saved === undefined ? null : intakeFromProfile(profile ?? undefined, saved ?? undefined)),
    [profile, saved],
  );
  const answers = edited ?? initial;

  const steps = useMemo<Step[]>(() => {
    const base: Step[] = ['goal', 'experience', 'days', 'length', 'equipment', 'focus', 'limits', 'extras'];
    return ai && consent === null && !editing ? ['consent', ...base] : base;
  }, [ai, consent, editing]);

  if (!answers || consent === undefined) return <Loader />;
  const step = steps[Math.min(index, steps.length - 1)]!;
  const last = index >= steps.length - 1;
  const set = (patch: Partial<PlanIntake>) => setEdited((a) => ({ ...(a ?? answers), ...patch }));
  const questionSteps: Step[] = steps.filter((s) => s !== 'consent');
  const qIndex = questionSteps.indexOf(step);
  const optional = step === 'focus' || step === 'limits' || step === 'extras';
  const aiOn = !!ai && useAi && consent !== null;

  const back = () => (index > 0 ? setIndex(index - 1) : navigate(-1));
  const next = async () => {
    if (!last) {
      setIndex(index + 1);
      return;
    }
    if (editing) {
      await saveIntake(answers);
      toast('Respuestas guardadas');
      navigate('/entreno/coach', { replace: true });
      return;
    }
    setBusy(true);
    navigate('/entreno/coach', { replace: true });
    await createPlan(answers, aiOn);
  };

  const setDays = (n: number) => {
    const untouched = sameDays(answers.preferredDays, defaultDays(answers.daysPerWeek));
    set({ daysPerWeek: n, preferredDays: untouched ? defaultDays(n) : answers.preferredDays });
  };

  return (
    <div className="coach-intake">
      <div className="coach-intake__top">
        <IconButton label="Atrás" onClick={back}>
          <ArrowLeft />
        </IconButton>
        {step !== 'consent' ? (
          <div className="coach-intake__progress" aria-label={`Pregunta ${qIndex + 1} de ${questionSteps.length}`}>
            {questionSteps.map((s, i) => (
              <span key={s} className={i < qIndex ? 'is-done' : i === qIndex ? 'is-on' : undefined} />
            ))}
          </div>
        ) : (
          <span className="grow" />
        )}
        {optional && !last ? (
          <button type="button" className="coach-intake__skip" onClick={() => void next()}>
            Saltar
          </button>
        ) : (
          <span style={{ width: 44 }} />
        )}
      </div>

      <div className="coach-intake__mascot" aria-hidden="true">
        <Mascot expression={FACE[step]} size={64} />
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={step}
          className="coach-intake__body"
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -24 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
        >
          <motion.div initial="initial" animate="enter" variants={{ enter: { transition: { staggerChildren: 0.05 } } }} className="vstack" style={{ gap: 18 }}>
            {step === 'consent' && (
              <ConsentStep
                onAccept={async () => {
                  // With consent saved the consent screen leaves the list, so the same index is now the first question.
                  await giveCoachConsent();
                  setUseAi(true);
                  window.scrollTo({ top: 0 });
                }}
                onDevice={() => {
                  setUseAi(false);
                  setIndex(index + 1);
                }}
              />
            )}

            {step === 'goal' && (
              <>
                <Head eyebrow="Tu objetivo" title="¿Para qué entrenas?" lead="Todo el plan se construye alrededor de esto." />
                <ChoiceList
                  label="Objetivo"
                  options={GOAL_OPTIONS.map((g) => ({ value: g.id, label: g.title, description: g.sub, icon: GOAL_ICONS[g.id] }))}
                  value={answers.goal}
                  onChange={(goal) => set({ goal })}
                />
              </>
            )}

            {step === 'experience' && (
              <>
                <Head eyebrow="Experiencia" title="¿Desde dónde empiezas?" lead="Marca el ritmo de progresión y cuánto te explico cada ejercicio." />
                <ChoiceList
                  label="Experiencia"
                  options={EXPERIENCE_OPTIONS.map((g) => ({ value: g.id, label: g.title, description: g.sub, icon: EXP_ICONS[g.id] }))}
                  value={answers.experience}
                  onChange={(experience) => set({ experience })}
                />
              </>
            )}

            {step === 'days' && (
              <>
                <Head eyebrow="Tu semana" title="¿Cuántos días a la semana?" lead="Elige lo que de verdad vas a mantener, no la mejor semana que te imaginas." />
                <Question label="Días por semana">
                  {({ labelId }) => (
                    <ChipChoice
                      label="Días por semana"
                      labelledBy={labelId}
                      options={[1, 2, 3, 4, 5, 6, 7].map((n) => ({ value: String(n), label: String(n) }))}
                      value={String(answers.daysPerWeek)}
                      onChange={(v) => setDays(Number(v))}
                    />
                  )}
                </Question>
                <Question label="¿Qué días te vienen mejor?" hint="Opcional. Si eliges menos, completo yo los que faltan con descanso entre medias.">
                  {({ labelId }) => <DayPicker days={answers.preferredDays} onChange={(preferredDays) => set({ preferredDays })} labelledBy={labelId} />}
                </Question>
              </>
            )}

            {step === 'length' && (
              <>
                <Head eyebrow="Tiempo" title="¿Cuánto dura cada sesión?" lead="Incluido el calentamiento. Ajusto el número de ejercicios y series a este tiempo." />
                <Question label="Minutos por sesión">
                  {({ labelId }) => (
                    <ChipChoice
                      label="Minutos por sesión"
                      labelledBy={labelId}
                      options={SESSION_LENGTHS.map((n) => ({ value: String(n), label: `${n} min` }))}
                      value={String(answers.sessionMin)}
                      onChange={(v) => set({ sessionMin: Number(v) })}
                    />
                  )}
                </Question>
              </>
            )}

            {step === 'equipment' && (
              <>
                <Head eyebrow="Dónde y con qué" title="¿Dónde entrenas?" lead="Solo uso ejercicios que puedas hacer con lo que tienes." />
                <ChoiceList
                  label="Lugar"
                  layout="tiles"
                  options={PLACE_OPTIONS.map((p) => ({ value: p.id, label: p.title, icon: PLACE_ICONS[p.id] }))}
                  value={answers.place}
                  onChange={(place) => set({ place, equipment: PLACE_OPTIONS.find((p) => p.id === place)!.kit.slice() })}
                />
                <Question label="Material disponible" hint="Tu peso corporal siempre cuenta. Marca todo lo que tengas.">
                  {({ labelId, hintId }) => (
                    <ChipToggleGroup<Kit>
                      label="Material disponible"
                      labelledBy={labelId}
                      describedBy={hintId}
                      options={KIT_OPTIONS.map((k) => ({ value: k.id, label: k.label }))}
                      values={answers.equipment}
                      onChange={(equipment) => set({ equipment })}
                    />
                  )}
                </Question>
              </>
            )}

            {step === 'focus' && (
              <>
                <Head eyebrow="Prioridades" title="¿Algo que quieras priorizar?" lead="Opcional. Le doy un poco más de trabajo a hasta tres grupos." />
                <Question label="Grupos a priorizar" aside={`${answers.focus.length} de 3`}>
                  {({ labelId }) => (
                    <ChipToggleGroup<MuscleGroup>
                      label="Grupos a priorizar"
                      labelledBy={labelId}
                      max={3}
                      options={FOCUS.map((m) => ({ value: m, label: MUSCLE_GROUPS.find((g) => g.id === m)!.short }))}
                      values={answers.focus}
                      onChange={(focus) => set({ focus })}
                    />
                  )}
                </Question>
              </>
            )}

            {step === 'limits' && (
              <>
                <Head eyebrow="Tu cuerpo" title="¿Alguna lesión o molestia?" lead="Opcional. Dejo fuera los ejercicios que más carguen esa zona. No sustituye la opinión de un profesional." />
                <TextAreaField
                  label="Lesiones, molestias o movimientos que evitar"
                  placeholder="Por ejemplo: me molesta el hombro derecho al subir los brazos"
                  value={answers.limitations}
                  maxLength={INTAKE_TEXT_MAX}
                  rows={4}
                  onChange={(e) => set({ limitations: e.target.value })}
                />
              </>
            )}

            {step === 'extras' && (
              <>
                <Head eyebrow="Lo último" title="¿Algo más que deba saber?" lead="Opcional. Ejercicios que te gustan, los que prefieres evitar o cualquier detalle." />
                <TextAreaField label="Me gusta" placeholder="Dominadas, sentadilla…" value={answers.likes} maxLength={INTAKE_TEXT_MAX} rows={2} onChange={(e) => set({ likes: e.target.value })} />
                <TextAreaField label="Prefiero evitar" placeholder="Burpees, peso muerto…" value={answers.dislikes} maxLength={INTAKE_TEXT_MAX} rows={2} onChange={(e) => set({ dislikes: e.target.value })} />
                <TextAreaField label="Notas" placeholder="Corro los domingos, quiero preparar una carrera…" value={answers.notes} maxLength={INTAKE_TEXT_MAX} rows={2} onChange={(e) => set({ notes: e.target.value })} />
                {!editing && (
                  <p className="coach-intake__where">
                    {aiOn ? (
                      <>
                        <Sparkles aria-hidden="true" /> Tu plan lo diseña el coach con IA a partir de tus respuestas.
                      </>
                    ) : (
                      <>
                        <ShieldCheck aria-hidden="true" /> Tu plan se crea en tu dispositivo: no se envía nada.
                      </>
                    )}
                  </p>
                )}
              </>
            )}
          </motion.div>
        </motion.div>
      </AnimatePresence>

      {step !== 'consent' && (
        <div className="coach-intake__actions">
          <Button block size="lg" loading={busy} icon={last && !editing ? <Wand2 /> : undefined} onClick={() => void next()}>
            {last ? (editing ? 'Guardar respuestas' : 'Crear mi plan') : 'Continuar'}
          </Button>
        </div>
      )}
    </div>
  );
}

function Head({ eyebrow, title, lead }: { eyebrow: string; title: string; lead: string }) {
  return (
    <div className="coach-intake__head">
      <span className="coach-intake__eyebrow">{eyebrow}</span>
      <h1 className="coach-intake__title">{title}</h1>
      <p className="coach-intake__lead">{lead}</p>
    </div>
  );
}

function ConsentStep({ onAccept, onDevice }: { onAccept: () => Promise<void>; onDevice: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Head
        eyebrow="Antes de empezar"
        title="Tu coach con IA"
        lead="Para diseñar tu plan y responderte, el coach envía estos datos, a través del servidor de RUMBO, al servicio de IA que usa (Claude, de Anthropic). Se usan para responderte y el servidor de RUMBO no los guarda."
      />
      <ul className="coach-consent">
        {CATEGORIES.map((c) => (
          <li key={c.id}>
            <ShieldCheck aria-hidden="true" />
            <div>
              <p className="coach-consent__title">{c.title}</p>
              <p className="coach-consent__text">{c.detail}</p>
            </div>
          </li>
        ))}
      </ul>
      <p className="coach-consent__never">{NEVER_SENT}</p>
      <div className="vstack" style={{ gap: 10 }}>
        <Button
          block
          size="lg"
          loading={busy}
          icon={<Sparkles />}
          onClick={async () => {
            setBusy(true);
            await onAccept();
            setBusy(false);
          }}
        >
          Aceptar y continuar
        </Button>
        <Button block variant="secondary" icon={<ShieldCheck />} onClick={onDevice}>
          Crear el plan solo en mi dispositivo
        </Button>
        <p className="t-small" style={{ color: 'var(--text-3)', textAlign: 'center' }}>
          Puedes retirar el permiso cuando quieras desde el menú del coach.
        </p>
      </div>
    </>
  );
}
