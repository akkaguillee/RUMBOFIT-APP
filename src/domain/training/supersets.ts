import type { WorkoutExercise } from '../types';

export interface SupersetInfo {
  letter: string;
  pos: number;
  size: number;
}

/** Letters for the supersets in order of appearance (A, B…), with each exercise's place in its round. */
export function supersetsOf(exercises: readonly WorkoutExercise[]): Map<string, SupersetInfo> {
  const out = new Map<string, SupersetInfo>();
  const letters = new Map<string, string>();
  for (const ex of exercises) {
    if (!ex.superset) continue;
    const members = exercises.filter((e) => e.superset === ex.superset);
    if (members.length < 2) continue;
    if (!letters.has(ex.superset)) letters.set(ex.superset, String.fromCharCode(65 + letters.size));
    out.set(ex.uid, { letter: letters.get(ex.superset)!, pos: members.indexOf(ex) + 1, size: members.length });
  }
  return out;
}

/** Whether finishing a set of this exercise should start the rest timer: in a superset, only after the last exercise of the round. */
export function restsAfter(exercises: readonly WorkoutExercise[], ex: WorkoutExercise): boolean {
  if (!ex.superset) return true;
  const members = exercises.filter((e) => e.superset === ex.superset);
  return members.length < 2 || members[members.length - 1]!.uid === ex.uid;
}
