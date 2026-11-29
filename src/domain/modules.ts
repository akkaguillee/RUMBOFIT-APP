/**
 * Which parts of RUMBO someone wants to see. Turning a module off only hides
 * it (navigation, Inicio cards, celebrations); no data is deleted, and turning
 * it back on brings everything back as it was.
 */

export const MODULES_KEY = 'modules';

export type ModuleId = 'training' | 'body' | 'habits' | 'milestones';

export const MODULES: { id: ModuleId; title: string; detail: string; section: string }[] = [
  { id: 'training', title: 'Entreno', detail: 'Plan, rutinas, sesiones, estadísticas y el coach.', section: '/entreno' },
  { id: 'body', title: 'Peso y cuerpo', detail: 'Progresos: peso, medidas, fotos, IMC, calorías y la revisión semanal.', section: '/progresos' },
  { id: 'habits', title: 'Hábitos', detail: 'Agua, pasos y comidas con el escáner.', section: '/habitos' },
  { id: 'milestones', title: 'Hitos', detail: 'Logros, rachas y sus celebraciones.', section: '/hitos' },
];

export type ModuleSet = Record<ModuleId, boolean>;

export const ALL_ON: ModuleSet = { training: true, body: true, habits: true, milestones: true };

export const PRESETS: { id: string; title: string; detail: string; modules: ModuleSet }[] = [
  { id: 'train', title: 'Solo entrenar', detail: 'Entreno y nada más.', modules: { training: true, body: false, habits: false, milestones: false } },
  { id: 'train-body', title: 'Entreno y cuerpo', detail: 'Entreno, peso, medidas y fotos.', modules: { training: true, body: true, habits: false, milestones: true } },
  { id: 'all', title: 'Todo', detail: 'Todo RUMBO.', modules: ALL_ON },
];

export function normalizeModules(raw: unknown): ModuleSet {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<ModuleId, unknown>>;
  const out = { ...ALL_ON };
  for (const m of MODULES) if (typeof o[m.id] === 'boolean') out[m.id] = o[m.id] as boolean;
  // At least one module stays on: an empty app helps nobody.
  if (!MODULES.some((m) => out[m.id])) return { ...ALL_ON };
  return out;
}

export const presetOf = (set: ModuleSet) => PRESETS.find((p) => MODULES.every((m) => p.modules[m.id] === set[m.id]))?.id;

/** Whether a route belongs to a module that is off. Inicio, Perfil and the rest always show. */
export function sectionHidden(section: string, set: ModuleSet): boolean {
  const m = MODULES.find((x) => x.section === section);
  return m ? !set[m.id] : false;
}

/** Whether a tip topic belongs to a module that is on (topics of no module always are). */
export function topicAllowed(topic: string, set: ModuleSet): boolean {
  if (topic === 'water' || topic === 'steps' || topic === 'food') return set.habits;
  if (topic === 'training') return set.training;
  if (topic === 'weighing' || topic === 'progress') return set.body;
  return true;
}
