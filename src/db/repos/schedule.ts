import type { PlanSchedule } from '@/domain/plan/schedule';
import { SCHEDULE_KEY } from '@/domain/plan/schedule';
import { db } from '../db';

/** Saves how training is scheduled (weekly plan or rotation, and moved sessions). */
export async function saveSchedule(schedule: PlanSchedule): Promise<void> {
  await db.settings.put({ key: SCHEDULE_KEY, value: schedule });
}
