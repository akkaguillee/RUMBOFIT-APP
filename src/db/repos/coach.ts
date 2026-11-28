import { useLiveQuery } from 'dexie-react-hooks';
import { CONSENT_VERSION } from '@/domain/coach/payload';
import type { CoachMessage } from '@/domain/coach/types';
import { normalizeIntake, type PlanIntake } from '@/domain/plan/intake';
import { db } from '../db';

/** The coach's conversation, the questionnaire answers and the consent, all on the device. */

export const COACH_INTAKE_KEY = 'coachIntake';
export const COACH_CONSENT_KEY = 'coachConsent';

export interface CoachConsent {
  version: number;
  at: number;
}

const MAX_MESSAGES = 400;

export async function addCoachMessage(m: Omit<CoachMessage, 'id' | 'at'> & { at?: number }): Promise<number> {
  const id = (await db.coach.add({ ...m, at: m.at ?? Date.now() })) as number;
  // Keep the thread bounded: the oldest lines go first.
  const count = await db.coach.count();
  if (count > MAX_MESSAGES) {
    const old = await db.coach.orderBy('at').limit(count - MAX_MESSAGES).primaryKeys();
    await db.coach.bulkDelete(old);
  }
  return id;
}

export async function updateCoachMessage(id: number, patch: Partial<CoachMessage>): Promise<void> {
  await db.coach.update(id, patch);
}

export async function clearCoachChat(): Promise<void> {
  await db.coach.clear();
}

export async function coachMessages(): Promise<CoachMessage[]> {
  return db.coach.orderBy('at').toArray();
}

export function useCoachMessages() {
  return useLiveQuery(() => db.coach.orderBy('at').toArray(), []);
}

export async function saveIntake(intake: PlanIntake): Promise<void> {
  await db.settings.put({ key: COACH_INTAKE_KEY, value: { ...intake, updatedAt: Date.now() } });
}

export async function loadIntake(): Promise<PlanIntake | undefined> {
  const raw = (await db.settings.get(COACH_INTAKE_KEY))?.value as Partial<PlanIntake> | undefined;
  return raw ? normalizeIntake(raw as PlanIntake & Record<string, unknown>) : undefined;
}

export function useIntake() {
  return useLiveQuery(async () => (await loadIntake()) ?? null, []);
}

export function useCoachConsent() {
  return useLiveQuery(async () => {
    const c = (await db.settings.get(COACH_CONSENT_KEY))?.value as CoachConsent | undefined;
    return c && c.version >= CONSENT_VERSION ? c : null;
  }, []);
}

export async function giveCoachConsent(): Promise<void> {
  await db.settings.put({ key: COACH_CONSENT_KEY, value: { version: CONSENT_VERSION, at: Date.now() } satisfies CoachConsent });
}

export async function withdrawCoachConsent(): Promise<void> {
  await db.settings.delete(COACH_CONSENT_KEY);
}
