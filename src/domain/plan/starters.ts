import { ALL_KIT, type Kit } from './equipment';
import { buildPlan } from './generator';
import { defaultDays, type PlanIntake } from './intake';
import type { PlanProposal } from './proposal';

/**
 * Ready-made plans that load as ordinary, editable routines. Most are the
 * plan builder with fixed answers; the 5×5 is the classic strength programme.
 */

export interface StarterPlan {
  id: string;
  title: string;
  sub: string;
  days: number;
  place: string;
  build: () => PlanProposal;
}

const intake = (over: Partial<PlanIntake>): PlanIntake => {
  const days = over.daysPerWeek ?? 3;
  return {
    goal: 'general',
    experience: 'new',
    daysPerWeek: days,
    preferredDays: defaultDays(days),
    sessionMin: 60,
    place: 'gym',
    equipment: [...ALL_KIT],
    focus: [],
    limitations: '',
    likes: '',
    dislikes: '',
    notes: '',
    updatedAt: 0,
    ...over,
  };
};

const fromBuilder = (name: string, over: Partial<PlanIntake>) => () => buildPlan(intake(over), { name, source: 'starter' });

const HOME_DB: Kit[] = ['dumbbells', 'bench', 'bands'];

function fiveByFive(): PlanProposal {
  const main = (exerciseId: string, sets: number, note: string, why: string) => ({
    exerciseId,
    sets,
    reps: 5,
    restSec: 180,
    progression: 'linear' as const,
    note,
    why,
  });
  return {
    source: 'starter',
    name: 'Fuerza 5×5',
    summary:
      'El clásico programa de fuerza: dos sesiones, A el lunes y el viernes y B el miércoles (si prefieres alternar B, A, B la semana siguiente, cambia los días en tu plan semanal). Pocos ejercicios y mucha calidad: cada vez que completas las cinco series de cinco, la carga sube; si fallas tres sesiones seguidas, baja un 10 % y vuelve a subir.',
    basedOn: 'el programa 5×5 clásico',
    week: ['a', null, 'b', null, 'a', null, null],
    routines: [
      {
        key: 'a',
        name: '5×5 · A',
        muscleGroups: ['quads', 'chest', 'back'],
        why: 'Sentadilla, press banca y remo: piernas, empuje y tirón en una sesión.',
        exercises: [
          main('squat', 5, 'Topes de seguridad en el rack y espalda neutra.', 'La sentadilla abre las dos sesiones: es el ejercicio que más rápido progresa.'),
          main('bench-press', 5, 'Escápulas juntas y pies firmes en el suelo.', 'El empuje horizontal del programa.'),
          main('barbell-row', 5, 'Torso a unos 45° y la barra hacia el ombligo.', 'Equilibra el press con un tirón pesado.'),
        ],
      },
      {
        key: 'b',
        name: '5×5 · B',
        muscleGroups: ['quads', 'shoulders', 'back'],
        why: 'Sentadilla, press militar y peso muerto (una sola serie de cinco, que ya es muy exigente).',
        exercises: [
          main('squat', 5, 'Topes de seguridad en el rack y espalda neutra.', 'La sentadilla se repite en cada sesión.'),
          main('overhead-press', 5, 'Glúteos y abdomen apretados para no arquear la espalda.', 'El empuje vertical del programa.'),
          { ...main('deadlift', 1, 'Barra pegada a las piernas; empuja el suelo con los pies.', 'Una serie de cinco: suficiente estímulo sin acumular fatiga.'), restSec: 240 },
        ],
      },
    ],
    newExercises: [],
    createdAt: Date.now(),
  };
}

export const STARTER_PLANS: StarterPlan[] = [
  {
    id: 'full-3',
    title: 'Cuerpo completo',
    sub: 'Ideal para empezar: todo el cuerpo tres veces por semana.',
    days: 3,
    place: 'Gimnasio',
    build: fromBuilder('Cuerpo completo · 3 días', { daysPerWeek: 3, goal: 'general', experience: 'new' }),
  },
  {
    id: 'upper-lower-4',
    title: 'Torso / Pierna',
    sub: 'Cada grupo dos veces por semana con más volumen.',
    days: 4,
    place: 'Gimnasio',
    build: fromBuilder('Torso / Pierna · 4 días', { daysPerWeek: 4, goal: 'muscle', experience: 'regular' }),
  },
  {
    id: 'ppl-6',
    title: 'Empuje / Tirón / Pierna',
    sub: 'Seis días para quien ya entrena con regularidad.',
    days: 6,
    place: 'Gimnasio',
    build: fromBuilder('Empuje / Tirón / Pierna · 6 días', { daysPerWeek: 6, goal: 'muscle', experience: 'regular', sessionMin: 60 }),
  },
  {
    id: 'five-by-five',
    title: 'Fuerza 5×5',
    sub: 'El clásico de fuerza: pocos básicos y la carga sube cada sesión.',
    days: 3,
    place: 'Barra y rack',
    build: fiveByFive,
  },
  {
    id: 'home-bodyweight',
    title: 'En casa, sin material',
    sub: 'Solo tu peso corporal, 30 minutos, tres días.',
    days: 3,
    place: 'Casa',
    build: fromBuilder('En casa sin material · 3 días', { daysPerWeek: 3, goal: 'general', experience: 'new', place: 'home', equipment: [], sessionMin: 30 }),
  },
  {
    id: 'home-dumbbells',
    title: 'Mancuernas en casa',
    sub: 'Mancuernas, banco y bandas: torso y pierna, cuatro días.',
    days: 4,
    place: 'Casa',
    build: fromBuilder('Mancuernas en casa · 4 días', { daysPerWeek: 4, goal: 'muscle', experience: 'new', place: 'home', equipment: HOME_DB, sessionMin: 45 }),
  },
];
