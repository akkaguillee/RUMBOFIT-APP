import { CalendarCheck, CalendarDays, Check, ChevronRight, Dumbbell, Droplets, Footprints, Plus, Scale, ScanLine, Sparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState, type CSSProperties } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAchievements, useCheckins, useModules, useSchedule } from '@/db/hooks';
import { MODULES } from '@/domain/modules';
import { reviewWeekFor } from '@/domain/checkin';
import { recapPeriod } from '@/domain/recap';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { DEFAULT_SCHEDULE, planForDate } from '@/domain/plan/schedule';
import { addWater } from '@/db/repos/tracking';
import { nextAchievement } from '@/domain/achievements/engine';
import { RARITIES } from '@/domain/achievements/catalog';
import { addDays, diffDays, formatDate, greeting, weekDays, weekdayIndex, WEEKDAY_SHORT } from '@/domain/dates';
import { percent } from '@/domain/habits';
import { dailyMessage } from '@/domain/messages';
import { muscleShort } from '@/domain/training/catalog';
import { formatFixed, formatInt, kgToDisplay } from '@/domain/units';
import { assessTrend, changeOverDays, deltaTone, goalDirection, goalProgress, latestWeight } from '@/domain/weight';
import { AnimatedNumber } from '@/ui/AnimatedNumber';
import { Button } from '@/ui/Button';
import { cheer } from '@/ui/cheer';
import { GlassCard, GlassLinkCard } from '@/ui/GlassCard';
import { Loader } from '@/ui/Loader';
import { liftVariants, riseVariants, spring } from '@/ui/motion';
import { Page } from '@/ui/Page';
import { ProgressBar } from '@/ui/ProgressBar';
import { ProgressRing } from '@/ui/ProgressRing';
import { StatusBadge } from '@/ui/StatusBadge';
import { toast, toastError } from '@/ui/toast';
import { useToday } from '@/ui/useToday';
import { BodySnapshotCard } from '../body/MiniCards';
import { AchievementBadge } from '../milestones/AchievementBadge';
import { usesWeightGoal } from '../shared/labels';
import { StepsSheet } from '../shared/sheets/StepsSheet';
import { WaterSheet } from '../shared/sheets/WaterSheet';
import { WeightSheet } from '../shared/sheets/WeightSheet';
import { unitsApi } from '../shared/units';
import { StreakCard } from '../streak/StreakCard';
import { TipCard } from '../tips/TipCard';
import { RumboMeter } from './RumboMeter';
import './dashboard.css';

const toneColor = (t: string) => (t === 'good' ? 'var(--good-text)' : t === 'bad' ? 'var(--bad-text)' : undefined);

/** "Hecho" pops in when a daily goal is completed while the screen is open (already done on arrival: it is just there). */
function DoneBadge({ show }: { show: boolean }) {
  return (
    <AnimatePresence initial={false}>
      {show && (
        <motion.span key="done" style={{ display: 'inline-flex' }} initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ opacity: 0 }} transition={{ ...spring.bouncy, delay: 0.6 }}>
          <StatusBadge tone="good" label="Hecho" />
        </motion.span>
      )}
    </AnimatePresence>
  );
}

export default function DashboardPage() {
  const ach = useAchievements();
  const schedule = useSchedule();
  const today = useToday();
  const modules = useModules();
  const allModules = MODULES.every((m) => modules[m.id]);
  const quickCount = (modules.body ? 1 : 0) + (modules.habits ? 3 : 0) + (modules.training ? 1 : 0);
  const checkins = useCheckins();
  // Friday to Monday: the week's review, until it's done.
  const reviewDue = checkins !== undefined && [4, 5, 6, 0].includes(weekdayIndex(today)) && !checkins.some((c) => c.week === reviewWeekFor(today));
  // The first week of a month: last month's recap, when there was training in it.
  const lastMonth = recapPeriod('month', addDays(today.slice(0, 8) + '01', -1));
  const trainedLastMonth = useLiveQuery(() => db.workouts.where('date').between(lastMonth.from, lastMonth.to, true, true).filter((w) => w.status === 'completed').count(), [lastMonth.from, lastMonth.to]);
  const recapDue = Number(today.slice(8)) <= 7 && (trainedLastMonth ?? 0) > 0 ? lastMonth.short : null;
  const navigate = useNavigate();
  const [sheet, setSheet] = useState<'weight' | 'water' | 'steps' | null>(null);

  const model = useMemo(() => {
    if (!ach?.data.profile) return null;
    const { data, metrics, states } = ach;
    const profile = data.profile!;
    const u = unitsApi(profile.units);
    const current = latestWeight(data.weights);
    const start = profile.startWeightKg;
    const target = profile.goalWeightKg;
    const direction = goalDirection(profile.goal, start, target);
    const progress = start !== undefined && target !== undefined && current ? goalProgress(start, current.kg, target) : null;
    const trend = assessTrend(data.weights, direction, today);
    const week = changeOverDays(data.weights, 7, today);

    const waterToday = data.water.filter((w) => w.date === today).reduce((a, w) => a + w.ml, 0);
    const stepsToday = data.steps.find((s) => s.date === today)?.steps ?? 0;
    const completedToday = data.workouts.filter((w) => w.status === 'completed' && w.date === today);
    const active = data.workouts.find((w) => w.status === 'active');
    const wd = weekdayIndex(today);
    const planDay = planForDate(today, data.plan, schedule ?? DEFAULT_SCHEDULE, data.templates, data.workouts);
    const hasPlan = data.plan.length > 0 || (schedule?.mode === 'rotation' && schedule.rotation.length > 0);
    const plannedToday = hasPlan ? !!planDay && !planDay.rest : profile.trainingDays.includes(wd);
    const plannedLabel = planDay && !planDay.rest ? planDay.label || planDay.muscleGroups.map(muscleShort).join(' · ') : '';

    const goalsTotal = 2 + (plannedToday ? 1 : 0);
    const goalsMet =
      (waterToday >= profile.waterGoalMl ? 1 : 0) + (stepsToday >= profile.stepsGoal ? 1 : 0) + (plannedToday && completedToday.length ? 1 : 0);

    const activeDays = new Set<string>([
      ...data.weights.map((w) => w.date),
      ...data.water.map((w) => w.date),
      ...data.steps.filter((s) => s.steps > 0).map((s) => s.date),
      ...data.workouts.filter((w) => w.status === 'completed').map((w) => w.date),
    ]);
    const sortedActive = [...activeDays].filter((d) => d <= today).sort();
    const lastActive = sortedActive[sortedActive.length - 1];

    const message = dailyMessage({
      today,
      hasAnyRecord: activeDays.size > 0,
      recordedToday: activeDays.has(today),
      currentStreak: metrics.currentStreak,
      daysSinceLast: lastActive ? diffDays(lastActive, today) : null,
      goalsMetToday: goalsMet,
      goalsTotal,
      workoutToday: completedToday.length > 0,
      plannedToday,
    });

    return {
      profile,
      u,
      current,
      start,
      target,
      direction,
      progress,
      trend,
      week,
      waterToday,
      stepsToday,
      completedToday,
      active,
      plannedToday,
      plannedLabel,
      goalsMet,
      goalsTotal,
      message,
      activeDays,
      next: nextAchievement(states),
      metrics,
    };
  }, [ach, today, schedule]);

  if (!model) return <Loader />;
  const { profile, u, current, start, target, progress, trend, week } = model;

  const quickWater = async () => {
    try {
      await addWater(today, 250);
      toast(`+${u.volume(250)} de agua`, { tone: 'success' });
      cheer();
    } catch (e) {
      toastError(e);
    }
  };

  const days = weekDays(today);
  const showWeightGoal = usesWeightGoal(profile.goal) && target !== undefined;

  return (
    <Page>
      <motion.header className="greet" variants={riseVariants}>
        <p className="t-eyebrow greet__date">{formatDate.header(today)}</p>
        <h1 className="greet__name">
          {greeting()}, <span>{profile.name}</span>
        </h1>
        <p className="greet__msg">{model.message}</p>
        {/* The brand line signs the greeting off, below the message and before the actions. */}
        <p className="hand greet__note" aria-hidden="true">
          tu ritmo, tu rumbo
        </p>
      </motion.header>

      <div className="dash" data-layout={allModules ? undefined : 'flow'}>
        {/* ── Quick actions ─────────────────────────────────────── */}
        {quickCount > 0 && (
        <motion.nav className="dash__actions" variants={riseVariants} aria-label="Registro rápido">
          <div className="quick" style={{ '--quick': quickCount } as CSSProperties}>
            {modules.body && (
            <button type="button" className="quick__btn" onClick={() => setSheet('weight')}>
              <span className="quick__icon icon-tile--accent">
                <Scale aria-hidden="true" />
              </span>
              Peso
            </button>
            )}
            {modules.habits && (
              <>
            <button type="button" className="quick__btn" onClick={() => setSheet('water')}>
              <span className="quick__icon icon-tile--water">
                <Droplets aria-hidden="true" />
              </span>
              Agua
            </button>
            <button type="button" className="quick__btn" onClick={() => setSheet('steps')}>
              <span className="quick__icon icon-tile--steps">
                <Footprints aria-hidden="true" />
              </span>
              Pasos
            </button>
            <button type="button" className="quick__btn" onClick={() => navigate('/habitos/escaner')}>
              <span className="quick__icon quick__icon--scan">
                <ScanLine aria-hidden="true" />
              </span>
              Escanear
            </button>
              </>
            )}
            {modules.training && (
            <button type="button" className="quick__btn" onClick={() => navigate(model.active ? '/entreno/sesion' : '/entreno')}>
              <span className="quick__icon quick__icon--train">
                <Dumbbell aria-hidden="true" />
              </span>
              {model.active ? 'Continuar' : 'Entrenar'}
            </button>
            )}
          </div>
        </motion.nav>
        )}

        {/* ── Today ─────────────────────────────────────────────── */}
        <motion.section className="dash__today rise-group" variants={liftVariants} aria-labelledby="today-title">
          <div className="section-head">
            <h2 id="today-title">Hoy</h2>
            {modules.habits && (
              <span className={`badge ${model.goalsMet >= model.goalsTotal ? 'badge--good' : ''}`}>
                {model.goalsMet >= model.goalsTotal && <Check aria-hidden="true" />}
                {model.goalsMet}/{model.goalsTotal} objetivos
              </span>
            )}
          </div>
          {modules.habits && (
          <div className="today-grid">
            <div className="glass habit-card">
              <div className="habit-card__head">
                <Link to="/habitos?tab=agua" className="habit-card__name">
                  Agua
                </Link>
                <DoneBadge show={model.waterToday >= profile.waterGoalMl} />
              </div>
              <div className="habit-card__ring">
                <ProgressRing value={model.waterToday / profile.waterGoalMl} size={96} stroke={9} tone="water" label="Agua de hoy">
                  <span className="t-num" style={{ fontWeight: 700, fontSize: 18 }}>
                    {percent(model.waterToday, profile.waterGoalMl)}%
                  </span>
                </ProgressRing>
              </div>
              <div className="habit-card__foot">
                <div>
                  <div className="habit-card__value">{u.volume(model.waterToday)}</div>
                  <div className="habit-card__goal">de {u.volume(profile.waterGoalMl)}</div>
                </div>
                <button type="button" className="mini-add" onClick={quickWater} aria-label={`Añadir ${u.volume(250)} de agua`}>
                  <Plus aria-hidden="true" />
                  {u.units === 'metric' ? '250' : '8,5'}
                </button>
              </div>
            </div>

            <div className="glass habit-card">
              <div className="habit-card__head">
                <Link to="/habitos?tab=pasos" className="habit-card__name">
                  Pasos
                </Link>
                <DoneBadge show={model.stepsToday >= profile.stepsGoal} />
              </div>
              <div className="habit-card__ring">
                <ProgressRing value={model.stepsToday / profile.stepsGoal} size={96} stroke={9} tone="steps" label="Pasos de hoy">
                  <span className="t-num" style={{ fontWeight: 700, fontSize: 18 }}>
                    {percent(model.stepsToday, profile.stepsGoal)}%
                  </span>
                </ProgressRing>
              </div>
              <div className="habit-card__foot">
                <div>
                  <div className="habit-card__value">
                    <AnimatedNumber value={model.stepsToday} format={(n) => formatInt(n)} />
                  </div>
                  <div className="habit-card__goal">de {formatInt(profile.stepsGoal)}</div>
                </div>
                <button type="button" className="mini-add" onClick={() => setSheet('steps')} aria-label="Registrar pasos">
                  <Plus aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
          )}
          <div className="today-more">
            {modules.training && (
            <GlassLinkCard to={model.active ? '/entreno/sesion' : '/entreno'} padded={false} rise={false} className="train-card">
              <span className={`icon-tile ${model.completedToday.length ? 'icon-tile--good' : 'icon-tile--accent'}`}>
                {model.completedToday.length ? <Check aria-hidden="true" /> : <Dumbbell aria-hidden="true" />}
              </span>
              <span className="grow">
                <span className="list-row__title" style={{ display: 'block' }}>
                  {model.active
                    ? 'Entrenamiento en curso'
                    : model.completedToday.length
                      ? `Entrenamiento completado`
                      : model.plannedToday
                        ? `Toca entrenar${model.plannedLabel ? `: ${model.plannedLabel}` : ''}`
                        : 'Día libre de entrenamiento'}
                </span>
                <span className="list-row__sub">
                  {model.active
                    ? 'Toca para continuar donde lo dejaste'
                    : model.completedToday.length
                      ? model.completedToday.map((w) => w.name).join(' · ')
                      : model.plannedToday
                        ? 'Cuando estés listo, empieza la sesión'
                        : 'Descansar también es progresar'}
                </span>
              </span>
              <ChevronRight aria-hidden="true" style={{ width: 18, color: 'var(--text-3)', flex: 'none' }} />
            </GlassLinkCard>
            )}

            {recapDue && modules.training && (
              <GlassLinkCard to="/resumen" padded={false} rise={false} className="train-card">
                <span className="icon-tile icon-tile--accent">
                  <Sparkles aria-hidden="true" />
                </span>
                <span className="grow">
                  <span className="list-row__title" style={{ display: 'block' }}>
                    Tu resumen de {recapDue}
                  </span>
                  <span className="list-row__sub">Tus números del mes y una imagen para compartirlos</span>
                </span>
                <ChevronRight aria-hidden="true" style={{ width: 18, color: 'var(--text-3)', flex: 'none' }} />
              </GlassLinkCard>
            )}

            {reviewDue && modules.body && (
              <GlassLinkCard to="/progresos?tab=semana" padded={false} rise={false} className="train-card checkin-prompt">
                <span className="icon-tile icon-tile--accent">
                  <CalendarCheck aria-hidden="true" />
                </span>
                <span className="grow">
                  <span className="list-row__title" style={{ display: 'block' }}>
                    Revisión semanal
                  </span>
                  <span className="list-row__sub">¿Qué tal la semana? Un minuto con Rumbi</span>
                </span>
                <ChevronRight aria-hidden="true" style={{ width: 18, color: 'var(--text-3)', flex: 'none' }} />
              </GlassLinkCard>
            )}
          </div>
        </motion.section>

        {/* ── Hero: weight progress ─────────────────────────────── */}
        {modules.body && (
        <GlassCard variant="glow" sheen className="dash__hero" aria-labelledby="hero-title">
          <div className="hero__top">
            <h2 id="hero-title" className="card__title">
              <Scale aria-hidden="true" />
              {showWeightGoal ? 'Tu rumbo hacia el objetivo' : 'Tu peso'}
            </h2>
            {current && <StatusBadge tone={trend.tone} label={trend.label} icon={trend.reliable ? undefined : 'pending'} />}
          </div>
          {current ? (
            <Link to="/progresos" aria-label="Ver evolución del peso" style={{ display: 'block', borderRadius: 24 }}>
              <RumboMeter
                progress={showWeightGoal && progress !== null ? progress : null}
                startLabel={showWeightGoal && start !== undefined ? u.weight(start) : undefined}
                goalLabel={showWeightGoal && target !== undefined ? u.weight(target) : undefined}
              >
                <span className="t-eyebrow">Peso actual</span>
                <span className="meter__value">
                  <AnimatedNumber className="t-hero" value={kgToDisplay(current.kg, profile.units)} format={(n) => formatFixed(n, 1)} />
                  <span className="meter__unit">{u.w}</span>
                </span>
                <span className="meter__caption">
                  {showWeightGoal && progress !== null
                    ? progress >= 1
                      ? '¡Objetivo alcanzado!'
                      : `${Math.max(0, Math.round(progress * 100))} % del camino`
                    : formatDate.relative(current.date, today)}
                </span>
              </RumboMeter>
            </Link>
          ) : (
            <div className="empty" style={{ padding: '28px 8px 8px' }}>
              <p className="empty__title">Registra tu primer peso</p>
              <p className="empty__text">Con un registro empezamos a dibujar tu evolución. No hace falta que sea perfecto.</p>
              <Button icon={<Plus />} onClick={() => setSheet('weight')}>
                Registrar peso
              </Button>
            </div>
          )}
          {current && (
            <div className="hero__stats">
              <div className="stat">
                <span className="stat__label">Inicial</span>
                <span className="stat__value">{start !== undefined ? u.weightValue(start) : '—'}<small>{u.w}</small></span>
              </div>
              <div className="stat">
                <span className="stat__label">{start !== undefined && current.kg <= start ? 'Perdido' : 'Cambio'}</span>
                <span className="stat__value">
                  {start !== undefined ? (current.kg <= start ? u.weightValue(start - current.kg) : u.weightDelta(current.kg - start).replace(` ${u.w}`, '')) : '—'}
                  <small>{u.w}</small>
                </span>
              </div>
              <div className="stat">
                <span className="stat__label">7 días</span>
                <span className="stat__value" style={{ color: week ? toneColor(deltaTone(week.delta, model.direction)) : undefined }}>
                  {week ? u.weightDelta(week.delta).replace(` ${u.w}`, '') : '—'}
                  <small>{u.w}</small>
                </span>
              </div>
            </div>
          )}
          {current && !showWeightGoal && usesWeightGoal(profile.goal) && (
            <p className="t-small" style={{ marginTop: 12 }}>
              <Link to="/perfil" className="link-btn">
                Define tu peso objetivo <ChevronRight aria-hidden="true" />
              </Link>
            </p>
          )}
        </GlassCard>
        )}

        {/* ── Streak ────────────────────────────────────────────── */}
        {modules.milestones && <StreakCard className="dash__streak" />}

        {/* ── Today's tip ───────────────────────────────────────── */}
        <TipCard className="dash__tip" />

        {/* ── Week ──────────────────────────────────────────────── */}
        <GlassLinkCard to="/calendario" className="dash__week" aria-label="Abrir calendario">
          <div className="card__head">
            <h2 className="card__title">
              <CalendarDays aria-hidden="true" />
              Esta semana
            </h2>
            <span className="t-small t-num">
              {days.filter((d) => model.activeDays.has(d)).length}/7 días activos
            </span>
          </div>
          <div className="week">
            {days.map((d, i) => {
              const s = ach!.data;
              const has = {
                w: s.weights.some((x) => x.date === d),
                a: s.water.some((x) => x.date === d),
                p: s.steps.some((x) => x.date === d && x.steps > 0),
                e: s.workouts.some((x) => x.date === d && x.status === 'completed'),
              };
              return (
                <div key={d} className="week__day" data-today={d === today}>
                  <span>{WEEKDAY_SHORT[i]}</span>
                  <span className="week__num">{Number(d.slice(8))}</span>
                  <span className="week__dots" aria-label={model.activeDays.has(d) ? 'Con registros' : 'Sin registros'}>
                    {has.w && <i style={{ background: 'var(--series-weight)' }} />}
                    {has.a && <i style={{ background: 'var(--series-water)' }} />}
                    {has.p && <i style={{ background: 'var(--series-steps)' }} />}
                    {has.e && <i style={{ boxShadow: 'inset 0 0 0 1.5px var(--text)' }} />}
                  </span>
                </div>
              );
            })}
          </div>
        </GlassLinkCard>

        {/* ── Body estimates ────────────────────────────────────── */}
        {modules.body && <BodySnapshotCard className="dash__body" />}
        {/* ── Next milestone ────────────────────────────────────── */}
        {model.next && modules.milestones && (
          <GlassLinkCard to="/hitos" className="dash__next" aria-label={`Próximo hito: ${model.next.def.name}`}>
            <div className="next-ms">
              <AchievementBadge icon={model.next.def.icon} rarity={model.next.def.rarity} unlocked={false} size={58} />
              <div className="grow">
                <p className="t-eyebrow">Próximo hito · {RARITIES[model.next.def.rarity].label}</p>
                <p className="list-row__title" style={{ margin: '2px 0 4px' }}>
                  {model.next.def.name}
                </p>
                <p className="t-small" style={{ marginBottom: 10 }}>
                  {model.next.def.description}
                </p>
                <ProgressBar value={model.next.progress} label={`Progreso de ${model.next.def.name}`} />
                <p className="t-small t-num" style={{ marginTop: 6 }}>
                  {formatInt(model.next.current)} / {formatInt(model.next.target)} {model.next.def.unit ?? ''}
                </p>
              </div>
            </div>
          </GlassLinkCard>
        )}

      </div>

      <WeightSheet open={sheet === 'weight'} onClose={() => setSheet(null)} units={profile.units} lastKg={current?.kg} />
      <WaterSheet open={sheet === 'water'} onClose={() => setSheet(null)} units={profile.units} />
      <StepsSheet open={sheet === 'steps'} onClose={() => setSheet(null)} />
    </Page>
  );
}
