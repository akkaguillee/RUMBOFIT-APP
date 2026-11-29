import { todayKey, type DateKey } from '@/domain/dates';
import type { ProgressPhoto } from '@/domain/types';
import { isProfilePhoto, ValidationError } from '@/domain/validation';
import { db } from '../db';

/** Progress photos. They live only on this device: the cloud sync skips this table. */

export async function addPhoto(input: { date: DateKey; pose: ProgressPhoto['pose']; image: string; note?: string }): Promise<number> {
  if (input.date > todayKey()) throw new ValidationError('La fecha no puede estar en el futuro.');
  if (!isProfilePhoto(input.image)) throw new ValidationError('La foto no es válida o es demasiado grande.');
  return (await db.photos.add({ date: input.date, pose: input.pose, image: input.image, note: input.note?.trim().slice(0, 200) || undefined, createdAt: Date.now() })) as number;
}

export async function deletePhoto(id: number): Promise<void> {
  await db.photos.delete(id);
}
