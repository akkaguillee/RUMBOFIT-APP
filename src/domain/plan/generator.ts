import { findCatalogExercise, muscleLabel } from '../training/catalog';
import type { MuscleGroup, ProgressionRule } from '../types';
import { ALL_KIT, canDo, kitLabel, type Kit } from './equipment';
import { EXPERIENCE_LABEL, GOAL_LABEL, scheduleDays, type PlanExperience, type PlanGoal, type PlanIntake } from './intake';
import { routineMinutes, type PlanProposal, type ProposalExercise, type ProposalRoutine } from './proposal';
import { matchExercise } from './textImport';

/**
 * The plan builder: a complete weekly plan from the questionnaire, worked out
 * on the device with no network. It is also the coach's fallback and the
 * source of the starter plans. Every choice carries its reason in plain words.
 */

type Role = 'main' | 'secondary' | 'accessory' | 'core' | 'conditioning' | 'mobility';

interface Slot {
  pattern: Pattern;
  role: Role;
}

type Pattern =
  | 'squat'
  | 'squat2'
  | 'hinge'
  | 'hinge2'
  | 'lunge'
  | 'hamstring'
  | 'quadIso'
  | 'calves'
  | 'hpush'
  | 'ipush'
  | 'vpush'
  | 'hpull'
  | 'hpull2'
  | 'vpull'
  | 'chestIso'
  | 'lateral'
  | 'rearDelt'
  | 'biceps'
  | 'biceps2'
  | 'triceps'
  | 'triceps2'
  | 'glute'
  | 'core'
  | 'core2'
  | 'conditioning'
  | 'mobility'
  | 'mobility2'
  | 'recovery';

/** Candidates for each movement pattern, best first, for experienced lifters and for beginners. */
const CANDIDATES: Record<Pattern, { regular: string[]; new: string[] }> = {
  squat: {
    regular: ['squat', 'hack-squat', 'leg-press', 'goblet-squat', 'bulgarian-split-squat', 'bodyweight-squat'],
    new: ['goblet-squat', 'leg-press', 'hack-squat', 'squat', 'bodyweight-squat'],
  },
  squat2: {
    regular: ['leg-press', 'hack-squat', 'goblet-squat', 'bulgarian-split-squat', 'reverse-lunge', 'bodyweight-squat'],
    new: ['leg-press', 'goblet-squat', 'bodyweight-squat', 'reverse-lunge'],
  },
  hinge: {
    regular: ['romanian-deadlift', 'deadlift', 'hip-thrust', 'kettlebell-swing', 'single-leg-rdl', 'glute-bridge'],
    new: ['romanian-deadlift', 'hip-thrust', 'glute-bridge', 'kettlebell-swing', 'single-leg-rdl'],
  },
  hinge2: {
    regular: ['deadlift', 'hip-thrust', 'romanian-deadlift', 'kettlebell-swing', 'glute-bridge', 'single-leg-rdl'],
    new: ['hip-thrust', 'glute-bridge', 'romanian-deadlift', 'kettlebell-swing', 'single-leg-rdl'],
  },
  lunge: {
    regular: ['bulgarian-split-squat', 'lunge', 'reverse-lunge', 'step-up'],
    new: ['reverse-lunge', 'step-up', 'lunge', 'bulgarian-split-squat'],
  },
  hamstring: { regular: ['leg-curl', 'single-leg-rdl', 'glute-bridge'], new: ['leg-curl', 'single-leg-rdl', 'glute-bridge'] },
  quadIso: { regular: ['leg-extension', 'step-up', 'reverse-lunge'], new: ['leg-extension', 'step-up', 'bodyweight-squat'] },
  calves: { regular: ['standing-calf-raise', 'seated-calf-raise'], new: ['standing-calf-raise', 'seated-calf-raise'] },
  hpush: {
    regular: ['bench-press', 'db-bench-press', 'machine-chest-press', 'push-up', 'dips-chest'],
    new: ['machine-chest-press', 'db-bench-press', 'push-up', 'bench-press'],
  },
  ipush: { regular: ['incline-db-press', 'dips-chest', 'push-up', 'machine-chest-press'], new: ['incline-db-press', 'push-up', 'machine-chest-press'] },
  vpush: { regular: ['overhead-press', 'db-shoulder-press', 'pike-push-up'], new: ['db-shoulder-press', 'pike-push-up', 'overhead-press'] },
  hpull: {
    regular: ['barbell-row', 'seated-cable-row', 'db-row', 't-bar-row', 'inverted-row', 'band-row', 'superman'],
    new: ['seated-cable-row', 'db-row', 'inverted-row', 'band-row', 'barbell-row', 'superman'],
  },
  hpull2: {
    regular: ['db-row', 'seated-cable-row', 't-bar-row', 'inverted-row', 'band-row'],
    new: ['db-row', 'seated-cable-row', 'band-row', 'inverted-row'],
  },
  vpull: {
    regular: ['pull-up', 'lat-pulldown', 'chin-up', 'inverted-row', 'band-row'],
    new: ['lat-pulldown', 'inverted-row', 'chin-up', 'band-row', 'pull-up'],
  },
  chestIso: { regular: ['cable-fly', 'pec-deck', 'push-up'], new: ['pec-deck', 'cable-fly', 'push-up'] },
  lateral: { regular: ['lateral-raise', 'cable-lateral-raise', 'band-pull-apart'], new: ['lateral-raise', 'cable-lateral-raise', 'band-pull-apart'] },
  rearDelt: { regular: ['face-pull', 'rear-delt-fly', 'band-pull-apart'], new: ['face-pull', 'band-pull-apart', 'rear-delt-fly'] },
  biceps: { regular: ['barbell-curl', 'biceps-curl', 'cable-curl', 'hammer-curl', 'chin-up'], new: ['biceps-curl', 'cable-curl', 'hammer-curl'] },
  biceps2: { regular: ['hammer-curl', 'cable-curl', 'biceps-curl'], new: ['hammer-curl', 'biceps-curl'] },
  triceps: {
    regular: ['triceps-pushdown', 'skull-crusher', 'overhead-triceps', 'diamond-push-up', 'bench-dips'],
    new: ['triceps-pushdown', 'overhead-triceps', 'bench-dips', 'diamond-push-up'],
  },
  triceps2: { regular: ['overhead-triceps', 'triceps-pushdown', 'diamond-push-up'], new: ['overhead-triceps', 'diamond-push-up', 'triceps-pushdown'] },
  glute: { regular: ['hip-thrust', 'cable-kickback', 'glute-bridge', 'hip-abduction'], new: ['glute-bridge', 'hip-thrust', 'hip-abduction'] },
  core: { regular: ['pallof-press', 'cable-crunch', 'plank', 'ab-wheel', 'leg-raise'], new: ['plank', 'dead-bug', 'pallof-press', 'side-plank'] },
  core2: { regular: ['side-plank', 'leg-raise', 'dead-bug', 'plank'], new: ['dead-bug', 'side-plank', 'plank'] },
  conditioning: {
    regular: ['rowing', 'bike', 'stair-climber', 'jump-rope', 'run', 'mountain-climber', 'burpee'],
    new: ['bike', 'elliptical', 'treadmill', 'walk', 'mountain-climber'],
  },
  mobility: { regular: ['hip-mobility', 'thoracic-rotation', 'ankle-mobility'], new: ['hip-mobility', 'thoracic-rotation', 'ankle-mobility'] },
  mobility2: { regular: ['thoracic-rotation', 'shoulder-dislocates', 'ankle-mobility'], new: ['thoracic-rotation', 'ankle-mobility'] },
  recovery: { regular: ['easy-walk', 'stretching', 'yoga-flow'], new: ['easy-walk', 'stretching', 'yoga-flow'] },
};

const PATTERN_PURPOSE: Record<Pattern, string> = {
  squat: 'el movimiento principal de pierna, la base de fuerza del tren inferior',
  squat2: 'más trabajo de cuádriceps con menos fatiga técnica',
  hinge: 'la bisagra de cadera: glúteos, isquios y espalda baja trabajando juntos',
  hinge2: 'una segunda bisagra de cadera para reforzar la cadena posterior',
  lunge: 'trabajo a una pierna para equilibrar ambos lados',
  hamstring: 'trabajo específico de isquiotibiales, que los básicos de pierna no cubren del todo',
  quadIso: 'volumen extra de cuádriceps sin cargar la espalda',
  calves: 'gemelos, un grupo pequeño que pide trabajo directo',
  hpush: 'el empuje horizontal principal para pecho, hombro anterior y tríceps',
  ipush: 'un segundo empuje, con otro ángulo, para completar el trabajo de pecho',
  vpush: 'empuje vertical para hombros fuertes y estables',
  hpull: 'remo horizontal para el grosor de la espalda y unos hombros sanos',
  hpull2: 'un segundo remo para equilibrar todo el empuje del día',
  vpull: 'tirón vertical para el dorsal ancho',
  chestIso: 'aislamiento de pecho para sumar volumen sin cargar hombros ni tríceps',
  lateral: 'deltoides lateral, el que da anchura a los hombros',
  rearDelt: 'deltoides posterior y zona escapular, clave para la postura',
  biceps: 'trabajo directo de bíceps',
  biceps2: 'bíceps y braquial con agarre neutro',
  triceps: 'trabajo directo de tríceps',
  triceps2: 'la porción larga del tríceps, que se estira por encima de la cabeza',
  glute: 'trabajo directo de glúteo',
  core: 'core estable para transmitir fuerza y proteger la espalda',
  core2: 'core lateral y antirrotación',
  conditioning: 'un bloque de cardio para la capacidad aeróbica y el gasto del día',
  mobility: 'movilidad de cadera y tronco',
  mobility2: 'movilidad de hombros y tobillos',
  recovery: 'actividad suave que ayuda a recuperar sin sumar fatiga',
};

/**
 * Exercises that do the same movement as `exerciseId` (a hinge for a hinge, a
 * vertical pull for a vertical pull), best first: the natural backups when a
 * machine is taken. Empty for exercises outside the plan builder's patterns.
 */
export function sameMovement(exerciseId: string): string[] {
  const out: string[] = [];
  for (const c of Object.values(CANDIDATES)) {
    if (!c.regular.includes(exerciseId) && !c.new.includes(exerciseId)) continue;
    for (const id of [...c.regular, ...c.new]) if (id !== exerciseId && !out.includes(id)) out.push(id);
  }
  return out;
}

/** Purpose of a fallback exercise when it stands in for a pattern it does not quite cover. */
const EXERCISE_PURPOSE: Record<string, string> = {
  superman: 'espalda baja y postura: sin material, es lo más parecido a un remo que puedes hacer',
  'glute-bridge': 'glúteos e isquios sin cargar la espalda',
  'band-pull-apart': 'deltoides posterior y zona escapular con la banda',
  'bodyweight-squat': 'el patrón de sentadilla con tu peso corporal, la base para progresar después',
};

const PATTERN_MUSCLE: Partial<Record<Pattern, MuscleGroup>> = {
  squat: 'quads',
  squat2: 'quads',
  hinge: 'hamstrings',
  hinge2: 'glutes',
  lunge: 'quads',
  hamstring: 'hamstrings',
  quadIso: 'quads',
  calves: 'calves',
  hpush: 'chest',
  ipush: 'chest',
  vpush: 'shoulders',
  hpull: 'back',
  hpull2: 'back',
  vpull: 'back',
  chestIso: 'chest',
  lateral: 'shoulders',
  rearDelt: 'shoulders',
  biceps: 'biceps',
  biceps2: 'biceps',
  triceps: 'triceps',
  triceps2: 'triceps',
  glute: 'glutes',
  core: 'core',
  core2: 'core',
};

type DayType =
  | 'fullA'
  | 'fullB'
  | 'fullC'
  | 'upperA'
  | 'upperB'
  | 'lowerA'
  | 'lowerB'
  | 'push'
  | 'pull'
  | 'legs'
  | 'push2'
  | 'pull2'
  | 'legs2'
  | 'recovery';

const s = (pattern: Pattern, role: Role): Slot => ({ pattern, role });

const DAYS: Record<DayType, { name: string; slots: Slot[]; why: string }> = {
  fullA: {
    name: 'Cuerpo completo A',
    why: 'Todo el cuerpo en una sesión: cada grupo recibe estímulo varias veces por semana.',
    slots: [s('squat', 'main'), s('hpush', 'main'), s('hpull', 'secondary'), s('hinge', 'secondary'), s('lateral', 'accessory'), s('core', 'core')],
  },
  fullB: {
    name: 'Cuerpo completo B',
    why: 'La segunda sesión de cuerpo completo cambia los patrones para repartir el trabajo.',
    slots: [s('hinge2', 'main'), s('vpush', 'main'), s('vpull', 'secondary'), s('lunge', 'secondary'), s('biceps', 'accessory'), s('triceps', 'accessory'), s('core2', 'core')],
  },
  fullC: {
    name: 'Cuerpo completo C',
    why: 'La tercera sesión vuelve a los básicos con variantes para sumar volumen sin repetir.',
    slots: [s('squat2', 'main'), s('ipush', 'main'), s('hpull2', 'secondary'), s('hamstring', 'accessory'), s('rearDelt', 'accessory'), s('core', 'core')],
  },
  upperA: {
    name: 'Torso A',
    why: 'Empuje y tirón equilibrados para pecho, espalda, hombros y brazos.',
    slots: [s('hpush', 'main'), s('hpull', 'main'), s('vpush', 'secondary'), s('vpull', 'secondary'), s('lateral', 'accessory'), s('biceps', 'accessory'), s('triceps', 'accessory')],
  },
  upperB: {
    name: 'Torso B',
    why: 'Segundo día de torso con ángulos distintos para repartir la carga.',
    slots: [s('vpull', 'main'), s('ipush', 'main'), s('hpull2', 'secondary'), s('chestIso', 'accessory'), s('rearDelt', 'accessory'), s('triceps2', 'accessory'), s('biceps2', 'accessory')],
  },
  lowerA: {
    name: 'Pierna A',
    why: 'Pierna con prioridad en cuádriceps y un buen trabajo de cadena posterior.',
    slots: [s('squat', 'main'), s('hinge', 'secondary'), s('lunge', 'secondary'), s('hamstring', 'accessory'), s('calves', 'accessory'), s('core', 'core')],
  },
  lowerB: {
    name: 'Pierna B',
    why: 'Pierna con prioridad en glúteos e isquios.',
    slots: [s('hinge2', 'main'), s('squat2', 'secondary'), s('quadIso', 'accessory'), s('hamstring', 'accessory'), s('glute', 'accessory'), s('calves', 'accessory'), s('core2', 'core')],
  },
  push: {
    name: 'Empuje',
    why: 'Pecho, hombros y tríceps: los músculos que empujan trabajan juntos.',
    slots: [s('hpush', 'main'), s('vpush', 'secondary'), s('ipush', 'secondary'), s('lateral', 'accessory'), s('triceps', 'accessory'), s('chestIso', 'accessory')],
  },
  pull: {
    name: 'Tirón',
    why: 'Espalda, deltoides posterior y bíceps: los músculos que tiran trabajan juntos.',
    slots: [s('vpull', 'main'), s('hpull', 'secondary'), s('hpull2', 'secondary'), s('rearDelt', 'accessory'), s('biceps', 'accessory'), s('biceps2', 'accessory')],
  },
  legs: {
    name: 'Pierna',
    why: 'Todo el tren inferior y el core en una sesión.',
    slots: [s('squat', 'main'), s('hinge', 'secondary'), s('squat2', 'secondary'), s('hamstring', 'accessory'), s('calves', 'accessory'), s('core', 'core')],
  },
  push2: {
    name: 'Empuje B',
    why: 'Segundo día de empuje con variantes para no repetir el mismo estímulo.',
    slots: [s('vpush', 'main'), s('ipush', 'secondary'), s('hpush', 'secondary'), s('lateral', 'accessory'), s('triceps2', 'accessory'), s('chestIso', 'accessory')],
  },
  pull2: {
    name: 'Tirón B',
    why: 'Segundo día de tirón con más remo y agarres distintos.',
    slots: [s('hpull', 'main'), s('vpull', 'secondary'), s('hpull2', 'secondary'), s('rearDelt', 'accessory'), s('biceps2', 'accessory'), s('biceps', 'accessory')],
  },
  legs2: {
    name: 'Pierna B',
    why: 'Segundo día de pierna con prioridad en la cadena posterior.',
    slots: [s('hinge2', 'main'), s('lunge', 'secondary'), s('quadIso', 'accessory'), s('hamstring', 'accessory'), s('glute', 'accessory'), s('calves', 'accessory'), s('core2', 'core')],
  },
  recovery: {
    name: 'Recuperación activa',
    why: 'Un día suave de movilidad y actividad ligera: suma movimiento sin restar recuperación.',
    slots: [s('mobility', 'mobility'), s('mobility2', 'mobility'), s('recovery', 'mobility')],
  },
};

function splitFor(days: number, goal: PlanGoal, experience: PlanExperience): { types: DayType[]; label: string } {
  switch (days) {
    case 1:
      return { types: ['fullA'], label: 'una sesión de cuerpo completo' };
    case 2:
      return { types: ['fullA', 'fullB'], label: 'dos sesiones de cuerpo completo' };
    case 3:
      return { types: ['fullA', 'fullB', 'fullC'], label: 'tres sesiones de cuerpo completo' };
    case 4:
      return { types: ['upperA', 'lowerA', 'upperB', 'lowerB'], label: 'torso y pierna dos veces por semana' };
    case 5:
      return experience === 'regular' && goal !== 'endurance'
        ? { types: ['push', 'pull', 'legs', 'upperB', 'lowerB'], label: 'empuje, tirón y pierna, más un torso y una pierna' }
        : { types: ['upperA', 'lowerA', 'fullC', 'upperB', 'lowerB'], label: 'torso y pierna con un día de cuerpo completo' };
    case 6:
      return { types: ['push', 'pull', 'legs', 'push2', 'pull2', 'legs2'], label: 'empuje, tirón y pierna dos veces por semana' };
    default:
      return { types: ['push', 'pull', 'legs', 'push2', 'pull2', 'legs2', 'recovery'], label: 'empuje, tirón y pierna dos veces y un día de recuperación activa' };
  }
}

interface Dose {
  sets: number;
  repsMin: number;
  repsMax?: number;
  restSec: number;
  progression: ProgressionRule;
  why: string;
}

function doseFor(role: Role, goal: PlanGoal, experience: PlanExperience): Dose {
  const novice = experience !== 'regular';
  if (role === 'core') return { sets: 3, repsMin: 10, repsMax: 15, restSec: 45, progression: 'double', why: 'repeticiones controladas, sin prisa' };
  if (role === 'main') {
    switch (goal) {
      case 'strength':
        return novice
          ? { sets: 3, repsMin: 5, restSec: 150, progression: 'linear', why: 'pocas repeticiones con más carga, y la carga sube cuando completas todas' }
          : { sets: 4, repsMin: 4, repsMax: 6, restSec: 180, progression: 'double', why: 'el rango que más fuerza construye' };
      case 'muscle':
        return { sets: novice ? 3 : 4, repsMin: 6, repsMax: 10, restSec: 120, progression: 'double', why: 'carga alta y volumen suficiente para crecer' };
      case 'fatloss':
        return { sets: 3, repsMin: 8, repsMax: 12, restSec: 90, progression: 'double', why: 'para mantener la fuerza mientras afinas' };
      case 'endurance':
        return { sets: 3, repsMin: 12, repsMax: 15, restSec: 60, progression: 'double', why: 'con descansos cortos para ganar resistencia' };
      default:
        return { sets: 3, repsMin: 8, repsMax: 12, restSec: 90, progression: 'double', why: 'fuerza y músculo a la vez' };
    }
  }
  if (role === 'secondary') {
    switch (goal) {
      case 'strength':
        return { sets: 3, repsMin: 6, repsMax: 8, restSec: 120, progression: 'double', why: 'para reforzar los básicos' };
      case 'endurance':
        return { sets: 3, repsMin: 12, repsMax: 15, restSec: 60, progression: 'double', why: 'con descansos cortos para ganar resistencia' };
      default:
        return { sets: 3, repsMin: 8, repsMax: 12, restSec: 90, progression: 'double', why: '' };
    }
  }
  // Accessories
  return goal === 'strength'
    ? { sets: 2, repsMin: 8, repsMax: 12, restSec: 75, progression: 'double', why: 'volumen de apoyo sin robar energía a los básicos' }
    : goal === 'endurance'
      ? { sets: 2, repsMin: 15, repsMax: 20, restSec: 45, progression: 'double', why: 'con descansos cortos para ganar resistencia' }
      : { sets: novice ? 2 : 3, repsMin: 10, repsMax: 15, restSec: 60, progression: 'double', why: 'para sumar volumen' };
}

/** Movements to keep out for each limitation the person mentions (always conservative). */
const LIMIT_RULES: { words: RegExp; label: string; avoid: string[] }[] = [
  {
    words: /hombro|manguito|clav[ií]cula/,
    label: 'el hombro',
    avoid: ['overhead-press', 'db-shoulder-press', 'pike-push-up', 'dips-chest', 'bench-dips', 'skull-crusher', 'clean-press', 'thruster', 'shoulder-dislocates', 'bench-press'],
  },
  {
    words: /rodilla|menisco|ligamento|r[oó]tula|tendinitis rotuliana/,
    label: 'la rodilla',
    avoid: ['squat', 'hack-squat', 'lunge', 'bulgarian-split-squat', 'reverse-lunge', 'step-up', 'jump-rope', 'burpee', 'run', 'leg-extension', 'nordic-curl', 'thruster', 'mountain-climber'],
  },
  {
    words: /espalda|lumbar|hernia|ci[aá]tica|columna|disco/,
    label: 'la espalda',
    avoid: ['deadlift', 'good-morning', 'barbell-row', 'squat', 't-bar-row', 'back-extension', 'superman', 'ab-wheel', 'clean-press', 'kettlebell-swing', 'romanian-deadlift', 'thruster', 'leg-raise'],
  },
  {
    words: /mu[ñn]eca|carpiano/,
    label: 'la muñeca',
    avoid: ['push-up', 'diamond-push-up', 'pike-push-up', 'barbell-curl', 'skull-crusher', 'wrist-curl', 'burpee', 'mountain-climber', 'dips-chest', 'bench-dips'],
  },
  { words: /codo|epicondil/, label: 'el codo', avoid: ['skull-crusher', 'close-grip-bench', 'dips-chest', 'bench-dips', 'diamond-push-up', 'overhead-triceps', 'barbell-curl'] },
  { words: /cadera|ingle|pubis/, label: 'la cadera', avoid: ['squat', 'bulgarian-split-squat', 'lunge', 'copenhagen-plank', 'hip-adduction', 'deadlift', 'good-morning'] },
  { words: /tobillo|aquiles|fascitis|pie\b/, label: 'el tobillo o el pie', avoid: ['jump-rope', 'run', 'burpee', 'lunge', 'reverse-lunge', 'step-up', 'standing-calf-raise'] },
  { words: /cuello|cervical/, label: 'el cuello', avoid: ['squat', 'overhead-press', 'crunch', 'leg-raise', 'superman'] },
];

/** Pregnancy is handled by a professional: the plan stays gentle and says so. */
const PREGNANCY = /embaraz|gestaci|posparto|postparto/;
const PREGNANCY_AVOID = ['deadlift', 'squat', 'crunch', 'leg-raise', 'ab-wheel', 'burpee', 'clean-press', 'thruster', 'kettlebell-swing', 'jump-rope', 'run', 'mountain-climber', 'good-morning', 'bench-press'];

const norm = (t: string) =>
  t
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

export interface LimitReading {
  labels: string[];
  avoid: Set<string>;
  pregnancy: boolean;
}

export function readLimitations(text: string): LimitReading {
  const t = norm(text);
  const labels: string[] = [];
  const avoid = new Set<string>();
  for (const rule of LIMIT_RULES) {
    if (rule.words.test(t) || rule.words.test(text.toLowerCase())) {
      labels.push(rule.label);
      rule.avoid.forEach((id) => avoid.add(id));
    }
  }
  const pregnancy = PREGNANCY.test(t);
  if (pregnancy) PREGNANCY_AVOID.forEach((id) => avoid.add(id));
  return { labels, avoid, pregnancy };
}

/** Exercises named in a free answer ("odio las sentadillas, me gustan las dominadas"). */
export function exercisesNamedIn(text: string): string[] {
  const ids = new Set<string>();
  for (const part of text.split(/[,.;\n]|\by\b|\be\b/)) {
    const words = part.trim();
    if (words.length < 4) continue;
    const m = matchExercise(words, { minScore: 0.72 });
    if (m) ids.add(m.id);
  }
  return [...ids];
}

interface Picker {
  kit: Kit[];
  avoid: Set<string>;
  liked: Set<string>;
  used: Set<string>;
  experience: PlanExperience;
}

function pick(pattern: Pattern, p: Picker): string | undefined {
  const list = p.experience === 'regular' ? CANDIDATES[pattern].regular : CANDIDATES[pattern].new;
  const usable = list.filter((id) => !p.avoid.has(id) && canDo(id, p.kit));
  const liked = usable.filter((id) => p.liked.has(id) && !p.used.has(id));
  const fresh = usable.filter((id) => !p.used.has(id));
  return liked[0] ?? fresh[0] ?? usable[0];
}

function subsFor(pattern: Pattern, chosen: string, p: Picker): string[] | undefined {
  const pool = [...CANDIDATES[pattern].regular, ...CANDIDATES[pattern].new];
  const subs = [...new Set(pool)].filter((id) => id !== chosen && !p.avoid.has(id) && canDo(id, p.kit)).slice(0, 3);
  return subs.length ? subs : undefined;
}

function exerciseFor(pattern: Pattern, role: Role, id: string, intake: PlanIntake, p: Picker): ProposalExercise {
  const def = findCatalogExercise(id);
  const purpose = EXERCISE_PURPOSE[id] ?? PATTERN_PURPOSE[pattern];
  const subs = role === 'mobility' || role === 'conditioning' ? undefined : subsFor(pattern, id, p);
  const note = def?.caution ?? def?.tip;
  if (role === 'conditioning') {
    const minutes = intake.goal === 'endurance' ? 20 : 12;
    return {
      exerciseId: id,
      sets: 1,
      durationSec: minutes * 60,
      restSec: 0,
      progression: 'none',
      why: `${capital(purpose)}: ${minutes} minutos a ritmo moderado, en el que puedas hablar con frases cortas.`,
      note,
    };
  }
  if (role === 'mobility') {
    const timed = def?.measure === 'time' || def?.measure === 'distance_time';
    return {
      exerciseId: id,
      sets: def?.measure === 'distance_time' ? 1 : 2,
      durationSec: timed ? (def?.measure === 'distance_time' ? 20 * 60 : 60) : undefined,
      reps: timed ? undefined : 10,
      restSec: 30,
      progression: 'none',
      why: `${capital(purpose)}.`,
      note,
    };
  }
  const dose = doseFor(role, intake.goal, intake.experience);
  const focus = PATTERN_MUSCLE[pattern] && intake.focus.includes(PATTERN_MUSCLE[pattern]!);
  const sets = Math.min(5, dose.sets + (focus ? 1 : 0));
  if (def?.measure === 'time') {
    const sec = role === 'core' ? (intake.experience === 'new' ? 30 : 45) : 40;
    return {
      exerciseId: id,
      sets,
      durationSec: sec,
      restSec: 45,
      progression: 'none',
      why: `${capital(purpose)}: ${sets} series de ${sec} s; cuando te resulten fáciles, suma 5 s.`,
      note,
    };
  }
  const bodyweight = def?.measure === 'reps';
  let repsMin = bodyweight && role !== 'core' ? Math.max(dose.repsMin, 8) : dose.repsMin;
  let repsMax = bodyweight && role !== 'core' ? Math.max(dose.repsMax ?? repsMin + 4, repsMin + 4) : dose.repsMax;
  // The deadlift stays in low reps: technique fades fast in long sets.
  if (id === 'deadlift') {
    repsMin = Math.min(repsMin, 5);
    repsMax = repsMax ? Math.min(repsMax, 8) : undefined;
  }
  const range = repsMax ? `${repsMin} a ${repsMax}` : `${repsMin}`;
  const why =
    `${capital(purpose)}. ${sets} series de ${range} repeticiones` +
    (bodyweight
      ? ': cuando llegues arriba del rango en todas, pasa a una variante más difícil o añade una serie.'
      : dose.why
        ? `, ${dose.why}.`
        : '.') +
    (focus ? ` Una serie más porque quieres priorizar ${muscleLabel(PATTERN_MUSCLE[pattern]!).toLowerCase()}.` : '');
  return {
    exerciseId: id,
    sets,
    reps: repsMin,
    repsMin: repsMax ? repsMin : undefined,
    repsMax,
    restSec: dose.restSec,
    progression: bodyweight ? 'double' : dose.progression,
    why,
    note,
    subs,
  };
}

const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Trims a routine to the session length: conditioning, core and accessories go first. */
function fitToTime(exercises: { ex: ProposalExercise; role: Role }[], minutes: number, cardioFirst: boolean): ProposalExercise[] {
  const list = [...exercises];
  const estimate = () => routineMinutes({ key: '', name: '', muscleGroups: [], exercises: list.map((x) => x.ex) });
  // When cardio is part of the goal it is the last thing to go.
  const dropOrder: Role[] = cardioFirst ? ['accessory', 'core', 'conditioning', 'secondary'] : ['conditioning', 'accessory', 'core', 'secondary'];
  for (const role of dropOrder) {
    while (estimate() > minutes && list.length > 3) {
      const idx = list.map((x) => x.role).lastIndexOf(role);
      if (idx < 0) break;
      list.splice(idx, 1);
    }
  }
  // Still long: one set less on accessories and secondaries (never below two).
  for (const x of list) {
    if (estimate() <= minutes) break;
    if ((x.role === 'accessory' || x.role === 'secondary') && x.ex.sets > 2) x.ex = { ...x.ex, sets: x.ex.sets - 1 };
  }
  return list.map((x) => x.ex);
}

function routineFor(type: DayType, key: string, intake: PlanIntake, p: Picker): ProposalRoutine {
  const day = DAYS[type];
  const picked: { ex: ProposalExercise; role: Role }[] = [];
  const slots = [...day.slots];
  // Fat loss and endurance add a cardio block at the end of strength days.
  if (type !== 'recovery' && (intake.goal === 'fatloss' || intake.goal === 'endurance')) slots.push(s('conditioning', 'conditioning'));
  for (const slot of slots) {
    const id = pick(slot.pattern, p);
    if (!id || picked.some((x) => x.ex.exerciseId === id)) continue;
    p.used.add(id);
    picked.push({ ex: exerciseFor(slot.pattern, slot.role, id, intake, p), role: slot.role });
  }
  const exercises = type === 'recovery' ? picked.map((x) => x.ex) : fitToTime(picked, intake.sessionMin, intake.goal === 'fatloss' || intake.goal === 'endurance');
  const muscleGroups = [
    ...new Set(exercises.map((e) => findCatalogExercise(e.exerciseId)?.muscle).filter((m): m is MuscleGroup => !!m && m !== 'mobility' && m !== 'recovery')),
  ];
  return { key, name: day.name, muscleGroups, why: day.why, exercises };
}

export interface BuildOptions {
  /** Extra exercise ids to avoid (from the user). */
  avoid?: string[];
  name?: string;
  source?: PlanProposal['source'];
}

export function buildPlan(intake: PlanIntake, opts: BuildOptions = {}): PlanProposal {
  const limits = readLimitations(intake.limitations);
  const disliked = exercisesNamedIn(intake.dislikes);
  const liked = exercisesNamedIn(intake.likes);
  const avoid = new Set([...limits.avoid, ...disliked, ...(opts.avoid ?? [])]);
  const picker: Picker = { kit: intake.equipment, avoid, liked: new Set(liked), used: new Set(), experience: intake.experience };

  const days = scheduleDays(intake);
  const split = splitFor(days.length, intake.goal, intake.experience);
  const routines = split.types.map((t, i) => routineFor(t, `r${i + 1}`, intake, picker));
  // Rename repeated names ("Pierna B" can appear twice in 6-day splits).
  const seen = new Map<string, number>();
  for (const r of routines) {
    const n = (seen.get(r.name) ?? 0) + 1;
    seen.set(r.name, n);
    if (n > 1) r.name = `${r.name} ${n}`;
  }
  const week: (string | null)[] = Array.from({ length: 7 }, () => null);
  days.forEach((d, i) => (week[d] = routines[i]?.key ?? null));

  const kitText =
    intake.equipment.length >= ALL_KIT.length - 1
      ? 'el material de un gimnasio'
      : intake.equipment.length
        ? intake.equipment.map(kitLabel).join(', ').toLowerCase()
        : 'solo tu peso corporal';
  const parts = [
    `${days.length} ${days.length === 1 ? 'día' : 'días'} por semana con ${split.label}, pensado para «${GOAL_LABEL[intake.goal].toLowerCase()}».`,
    `Sesiones de unos ${intake.sessionMin} minutos con ${kitText}.`,
    intake.experience === 'new'
      ? 'Al empezar, prioriza aprender bien cada movimiento con cargas cómodas: el progreso llega solo.'
      : intake.experience === 'returning'
        ? 'Al volver, empieza un poco por debajo de lo que hacías antes y sube durante las primeras semanas.'
        : 'Cuando completes el rango de repeticiones en todas las series, la carga sube.',
  ];
  const canPull = ['pullup_bar', 'bands', 'cables', 'machines', 'dumbbells', 'kettlebell', 'barbell'].some((k) => intake.equipment.includes(k as Kit));
  if (!canPull) parts.push('Sin material, la espalda es lo más difícil de entrenar: una banda elástica o una barra de dominadas mejorarían mucho este plan.');
  if (limits.labels.length) {
    parts.push(
      `Como mencionas molestias en ${limits.labels.join(' y ')}, hemos dejado fuera los ejercicios que más la cargan. Si sientes dolor (no agujetas), para y consulta con un profesional.`,
    );
  }
  if (limits.pregnancy) parts.push('Durante el embarazo o el posparto, revisa este plan con tu matrona o tu médico antes de empezar.');

  return {
    source: opts.source ?? 'builder',
    name: opts.name ?? `Plan de ${days.length} ${days.length === 1 ? 'día' : 'días'} · ${GOAL_LABEL[intake.goal]}`,
    summary: parts.join(' '),
    basedOn: `tus respuestas (${EXPERIENCE_LABEL[intake.experience].toLowerCase()})`,
    week,
    routines,
    newExercises: [],
    createdAt: Date.now(),
  };
}
