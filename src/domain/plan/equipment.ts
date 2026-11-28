import type { MuscleGroup } from '../types';

/** Equipment someone can have. Body weight and the outdoors are always available. */
export type Kit =
  | 'barbell'
  | 'dumbbells'
  | 'kettlebell'
  | 'machines'
  | 'cables'
  | 'bench'
  | 'pullup_bar'
  | 'dip_bars'
  | 'bands'
  | 'cardio_machines';

export const KIT_OPTIONS: { id: Kit; label: string; hint: string }[] = [
  { id: 'dumbbells', label: 'Mancuernas', hint: 'Fijas o ajustables' },
  { id: 'barbell', label: 'Barra y discos', hint: 'Con rack o soportes' },
  { id: 'bench', label: 'Banco', hint: 'Plano o inclinable' },
  { id: 'machines', label: 'Máquinas', hint: 'Prensa, curl femoral…' },
  { id: 'cables', label: 'Poleas', hint: 'Jalón, remo, polea alta' },
  { id: 'pullup_bar', label: 'Barra de dominadas', hint: 'En casa o en el parque' },
  { id: 'dip_bars', label: 'Paralelas', hint: 'Para fondos' },
  { id: 'kettlebell', label: 'Kettlebell', hint: 'Pesa rusa' },
  { id: 'bands', label: 'Bandas elásticas', hint: 'Con anclaje' },
  { id: 'cardio_machines', label: 'Máquinas de cardio', hint: 'Cinta, bici, elíptica, remo' },
];

export const ALL_KIT: Kit[] = KIT_OPTIONS.map((k) => k.id);
export const kitLabel = (k: Kit) => KIT_OPTIONS.find((o) => o.id === k)?.label ?? k;

/**
 * What each catalog exercise needs: any one of the listed kits is enough.
 * An empty list means body weight (or the street) is enough.
 */
const NEEDS: Record<string, Kit[]> = {
  'bench-press': ['barbell'],
  'incline-db-press': ['dumbbells'],
  'db-bench-press': ['dumbbells'],
  'cable-fly': ['cables'],
  'pec-deck': ['machines'],
  'push-up': [],
  'dips-chest': ['dip_bars'],
  'machine-chest-press': ['machines'],
  'diamond-push-up': [],
  'lat-pulldown': ['cables', 'machines'],
  'seated-cable-row': ['cables', 'machines'],
  'db-row': ['dumbbells', 'kettlebell'],
  'pull-up': ['pullup_bar'],
  'chin-up': ['pullup_bar'],
  'inverted-row': ['pullup_bar', 'barbell'],
  'band-row': ['bands', 'cables'],
  superman: [],
  'barbell-row': ['barbell'],
  deadlift: ['barbell'],
  't-bar-row': ['barbell', 'machines'],
  'straight-arm-pulldown': ['cables'],
  'back-extension': ['machines'],
  'overhead-press': ['barbell'],
  'db-shoulder-press': ['dumbbells', 'kettlebell'],
  'lateral-raise': ['dumbbells', 'bands'],
  'rear-delt-fly': ['dumbbells', 'bands'],
  'face-pull': ['cables', 'bands'],
  'cable-lateral-raise': ['cables'],
  'pike-push-up': [],
  'band-pull-apart': ['bands'],
  'biceps-curl': ['dumbbells', 'bands', 'kettlebell'],
  'hammer-curl': ['dumbbells', 'kettlebell'],
  'barbell-curl': ['barbell'],
  'preacher-curl': ['machines'],
  'cable-curl': ['cables'],
  'triceps-pushdown': ['cables', 'bands'],
  'overhead-triceps': ['dumbbells', 'cables', 'kettlebell'],
  'skull-crusher': ['barbell'],
  'close-grip-bench': ['barbell'],
  'bench-dips': ['bench'],
  'wrist-curl': ['dumbbells'],
  'farmer-walk': ['dumbbells', 'kettlebell'],
  'dead-hang': ['pullup_bar'],
  plank: [],
  crunch: [],
  'leg-raise': [],
  'dead-bug': [],
  'pallof-press': ['cables', 'bands'],
  'side-plank': [],
  'cable-crunch': ['cables'],
  'ab-wheel': [],
  'mountain-climber': [],
  squat: ['barbell'],
  'leg-press': ['machines'],
  'leg-extension': ['machines'],
  lunge: ['dumbbells', 'kettlebell'],
  'bulgarian-split-squat': ['dumbbells', 'bench'],
  'goblet-squat': ['dumbbells', 'kettlebell'],
  'hack-squat': ['machines'],
  'bodyweight-squat': [],
  'reverse-lunge': [],
  'leg-curl': ['machines'],
  'romanian-deadlift': ['barbell', 'dumbbells', 'kettlebell'],
  'good-morning': ['barbell'],
  'nordic-curl': [],
  'single-leg-rdl': [],
  'hip-thrust': ['barbell', 'dumbbells'],
  'glute-bridge': [],
  'cable-kickback': ['cables'],
  'step-up': ['bench'],
  'standing-calf-raise': [],
  'seated-calf-raise': ['machines'],
  'hip-adduction': ['machines'],
  'hip-abduction': ['machines', 'bands'],
  'copenhagen-plank': ['bench'],
  'kettlebell-swing': ['kettlebell'],
  burpee: [],
  thruster: ['barbell', 'dumbbells'],
  'clean-press': ['barbell', 'kettlebell'],
  treadmill: ['cardio_machines'],
  bike: ['cardio_machines'],
  elliptical: ['cardio_machines'],
  rowing: ['cardio_machines'],
  walk: [],
  run: [],
  'stair-climber': ['cardio_machines'],
  'jump-rope': [],
  swim: [],
  'hip-mobility': [],
  'thoracic-rotation': [],
  'shoulder-dislocates': ['bands'],
  'ankle-mobility': [],
  'yoga-flow': [],
  stretching: [],
  'foam-roll': [],
  'easy-walk': [],
  breathing: [],
};

/** Kits an exercise can be done with; undefined for exercises outside the catalog. */
export function kitsFor(exerciseId: string): Kit[] | undefined {
  return NEEDS[exerciseId];
}

/** Whether an exercise can be done with this equipment. Unknown exercises are allowed. */
export function canDo(exerciseId: string, kit: readonly Kit[]): boolean {
  const needs = NEEDS[exerciseId];
  if (!needs || needs.length === 0) return true;
  return needs.some((k) => kit.includes(k));
}

/** Load step for the next target: smaller for isolation and dumbbell work. */
export function defaultIncrement(exerciseId: string, muscle: MuscleGroup): number {
  const needs = NEEDS[exerciseId] ?? [];
  const big = ['quads', 'hamstrings', 'glutes', 'back'].includes(muscle);
  if (needs.includes('barbell') && needs.length === 1) return big ? 5 : 2.5;
  if (needs.includes('machines') && needs.length === 1) return big ? 5 : 2.5;
  return 2;
}

export const CATALOG_KIT_IDS = Object.keys(NEEDS);
