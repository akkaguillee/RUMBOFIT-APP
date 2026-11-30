import { useEffect, useSyncExternalStore } from 'react';
import { db } from '@/db/db';
import { addCoachMessage, coachMessages, loadIntake, saveIntake, updateCoachMessage } from '@/db/repos/coach';
import { applyPlanChangesToDb, applyProposal, readPlanFile, type ApplyOptions } from '@/db/repos/plan';
import { mutateExercises } from '@/db/repos/training';
import { makeResolver } from '@/db/sync';
import { askText, type AskKey } from '@/domain/coach/asks';
import { applySessionChanges } from '@/domain/coach/changes';
import { localAdapt, localDebrief } from '@/domain/coach/local';
import { buildPayload, type CoachRequest, type PayloadInput } from '@/domain/coach/payload';
import type { AdaptReason, CoachMessage, PlanChange, SessionChange } from '@/domain/coach/types';
import { toDateKey, todayKey, WEEKDAY_SHORT } from '@/domain/dates';
import { ALL_KIT, kitLabel } from '@/domain/plan/equipment';
import { buildPlan } from '@/domain/plan/generator';
import { EXPERIENCE_LABEL, GOAL_LABEL, PLACE_OPTIONS, type PlanIntake } from '@/domain/plan/intake';
import type { PlanProposal } from '@/domain/plan/proposal';
import { normalizeSchedule, planForDate, SCHEDULE_KEY } from '@/domain/plan/schedule';
import { parsePlanText } from '@/domain/plan/textImport';
import { muscleLabel } from '@/domain/training/catalog';
import { uid } from '@/domain/training/stats';
import { askForChanges, askForDebrief, askForPlan, askToAdapt, CoachApiError, coachErrorMessage, coachStatus, type Ctx } from './api';

/**
 * The coach's moves, used by every screen: build the payload from the device,
 * ask the server, check the answer and write it into the conversation. When
 * the AI is not available the plan builder and the on-device rules answer.
 */

// ── Status and "thinking" state ──────────────────────────────────────────

let aiStatus: boolean | null = null;
let statusRequest: Promise<boolean> | null = null;

export function refreshCoachStatus(): Promise<boolean> {
  statusRequest ??= coachStatus().then((s) => {
    aiStatus = s.ai;
    statusRequest = null;
    emit();
    return s.ai;
  });
  return statusRequest;
}

export interface Busy {
  label: string;
  seconds: number;
}

let busy: Busy | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

function setBusy(b: Busy | null) {
  busy = b;
  emit();
}

export function useCoachBusy(): Busy | null {
  return useSyncExternalStore(subscribe, () => busy);
}

/** True or false once known; null while asking the server. */
export function useAiAvailable(): boolean | null {
  const value = useSyncExternalStore(subscribe, () => aiStatus);
  useEffect(() => {
    if (aiStatus === null) void refreshCoachStatus();
  }, []);
  return value;
}

async function withBusy<T>(label: string, fn: (progress: (s: number) => void) => Promise<T>): Promise<T> {
  setBusy({ label, seconds: 0 });
  try {
    return await fn((seconds) => setBusy({ label, seconds }));
  } finally {
    setBusy(null);
  }
}

// ── Data from the device ─────────────────────────────────────────────────

async function payloadInput(): Promise<PayloadInput & { knows: (id: string) => boolean; resolve: ReturnType<typeof makeResolver> }> {
  const [profile, intake, templates, plan, workouts, weights, custom, messages, checkins] = await Promise.all([
    db.profile.get('me'),
    loadIntake(),
    db.templates.toArray(),
    db.plan.toArray(),
    db.workouts.toArray(),
    db.weights.toArray(),
    db.exercises.toArray(),
    coachMessages(),
    db.checkins.toArray(),
  ]);
  const resolve = makeResolver(custom);
  return {
    today: todayKey(),
    profile,
    intake,
    templates,
    plan,
    workouts,
    weights,
    custom: custom.filter((c) => !c.archived),
    messages,
    checkins,
    knows: (id) => !!resolve(id),
    resolve,
  };
}

const ctxOf = (d: Awaited<ReturnType<typeof payloadInput>>): Ctx => ({ knows: d.knows, planState: { templates: d.templates, plan: d.plan } });

// ── Conversation helpers ─────────────────────────────────────────────────

export function intakeSummary(i: PlanIntake): string {
  const place = PLACE_OPTIONS.find((p) => p.id === i.place)?.title ?? '';
  const days = i.preferredDays.length ? ` (${i.preferredDays.map((d) => WEEKDAY_SHORT[d]).join(', ')})` : '';
  const parts = [
    `Objetivo: ${GOAL_LABEL[i.goal].toLowerCase()}`,
    EXPERIENCE_LABEL[i.experience].toLowerCase(),
    `${i.daysPerWeek} ${i.daysPerWeek === 1 ? 'día' : 'días'} por semana${days}`,
    `${i.sessionMin} min por sesión`,
    place.toLowerCase(),
    i.equipment.length >= ALL_KIT.length - 1
      ? 'todo el material de un gimnasio'
      : i.equipment.length
        ? `material: ${i.equipment.map(kitLabel).join(', ').toLowerCase()}`
        : 'sin material',
  ];
  if (i.focus.length) parts.push(`prioridad: ${i.focus.map((m) => muscleLabel(m).toLowerCase()).join(', ')}`);
  if (i.limitations) parts.push(`limitaciones: ${i.limitations}`);
  if (i.likes) parts.push(`me gusta: ${i.likes}`);
  if (i.dislikes) parts.push(`prefiero evitar: ${i.dislikes}`);
  if (i.notes) parts.push(i.notes);
  return parts.join(' · ');
}

const isAbort = (e: unknown) => e instanceof CoachApiError && e.code === 'aborted';

async function coachSays(m: Omit<CoachMessage, 'id' | 'at' | 'role'>) {
  return addCoachMessage({ role: 'coach', ...m });
}

async function errorLine(e: unknown) {
  await coachSays({ kind: 'error', text: coachErrorMessage(e) });
}

// ── Plans ────────────────────────────────────────────────────────────────

export async function createPlan(intake: PlanIntake, useAi: boolean): Promise<void> {
  await saveIntake(intake);
  await addCoachMessage({ role: 'user', kind: 'intake', text: intakeSummary(intake) });
  let failure: string | null = null;
  if (useAi) {
    try {
      const d = await payloadInput();
      const res = await withBusy('Montando tu plan a medida', (p) => askForPlan({ task: 'plan', payload: buildPayload('plan', { ...d, intake }) }, ctxOf(d), p));
      await coachSays({ kind: 'plan', text: res.reply || '¡Tachán! Aquí tienes tu plan. Échale un ojo y, si te convence, lo guardamos.', proposal: res.proposal });
      return;
    } catch (e) {
      failure = coachErrorMessage(e);
    }
  }
  const proposal = buildPlan(intake);
  await coachSays({
    kind: 'plan',
    offline: true,
    proposal,
    text: failure
      ? `${failure} Pero tranqui: te he montado el plan aquí mismo, en tu dispositivo, con tus respuestas.`
      : '¡Listo! Te he montado el plan con tus respuestas. Revisa cada día y guárdalo cuando te convenza.',
  });
}

export async function refinePlan(proposal: PlanProposal, text: string): Promise<void> {
  await addCoachMessage({ role: 'user', kind: 'text', text });
  try {
    const d = await payloadInput();
    const res = await withBusy('Retocando tu plan', (p) => askForPlan({ task: 'refine', text, proposal, payload: buildPayload('refine', d) }, ctxOf(d), p));
    await coachSays({ kind: 'plan', text: res.reply || 'Hecho: retocado como me pediste. ¿Qué tal ahora?', proposal: res.proposal });
  } catch (e) {
    if (!isAbort(e)) await errorLine(e);
  }
}

/**
 * «Rumbi te escribe»: the question from the notification joins the chat as
 * Rumbi's line (once: tapping the same notice again adds nothing), so the
 * answer goes in the conversation and the coach reads it in context.
 */
export async function rumbiAsks(key: AskKey): Promise<void> {
  const today = todayKey();
  const [plan, schedule, templates, workouts, last] = await Promise.all([
    db.plan.toArray(),
    db.settings.get(SCHEDULE_KEY),
    db.templates.toArray(),
    db.workouts.where('status').equals('completed').toArray(),
    db.coach.orderBy('at').last(),
  ]);
  const day = planForDate(today, plan, normalizeSchedule(schedule?.value), templates, workouts);
  const text = askText(key, day && !day.rest ? day.label : undefined);
  if (last && last.role === 'coach' && last.text === text && toDateKey(new Date(last.at)) === today) return;
  await coachSays({ kind: 'text', text });
}

export async function sendChat(text: string): Promise<void> {
  await addCoachMessage({ role: 'user', kind: 'text', text });
  try {
    const d = await payloadInput();
    const res = await withBusy('Dándole vueltas', (p) => askForChanges({ task: 'chat', text, payload: buildPayload('chat', d) }, ctxOf(d), p));
    const suggest = (['create_plan', 'review_plan', 'debrief_last', 'import_plan'] as const).find((s) => s === res.suggest);
    await coachSays({ kind: res.changes.length ? 'review' : 'text', text: res.reply, changes: res.changes.length ? res.changes : undefined, suggest });
  } catch (e) {
    if (!isAbort(e)) await errorLine(e);
  }
}

export async function reviewPlan(): Promise<void> {
  await addCoachMessage({ role: 'user', kind: 'text', text: 'Revisa mi plan con lo que he entrenado.' });
  try {
    const d = await payloadInput();
    if (!d.templates.length) {
      await coachSays({ kind: 'text', text: '¡Aún no tienes rutinas guardadas, así que no hay nada que revisar! Empecemos por crear tu plan.', suggest: 'create_plan' });
      return;
    }
    const res = await withBusy('Repasando tus entrenos', (p) => askForChanges({ task: 'review', payload: buildPayload('review', d) }, ctxOf(d), p));
    await coachSays({ kind: 'review', text: res.reply, changes: res.changes });
  } catch (e) {
    if (!isAbort(e)) await errorLine(e);
  }
}

export async function lastWorkoutId(): Promise<number | undefined> {
  const done = await db.workouts.where('status').equals('completed').toArray();
  return done.sort((a, b) => b.date.localeCompare(a.date) || (b.endedAt ?? 0) - (a.endedAt ?? 0))[0]?.id;
}

export async function debriefWorkout(workoutId: number, useAi: boolean): Promise<void> {
  const d = await payloadInput();
  const w = d.workouts.find((x) => x.id === workoutId);
  if (!w) return;
  await addCoachMessage({ role: 'user', kind: 'text', text: `Analiza mi entrenamiento «${w.name}».` });
  const resolve = d.resolve;
  if (useAi) {
    try {
      const debrief = await withBusy('Repasando tu sesión, serie a serie', (p) =>
        askForDebrief({ task: 'debrief', payload: buildPayload('debrief', d, { workout: w, resolve }) }, p),
      );
      await coachSays({ kind: 'debrief', text: debrief.headline, debrief, workoutId });
      return;
    } catch (e) {
      if (isAbort(e)) return;
    }
  }
  const template = w.templateId !== undefined ? d.templates.find((t) => t.id === w.templateId) : undefined;
  const debrief = localDebrief(w, d.workouts, resolve, template);
  await coachSays({ kind: 'debrief', text: debrief.headline, debrief, workoutId, offline: true });
}

// ── Importing ────────────────────────────────────────────────────────────

export async function importText(text: string, useAi: boolean): Promise<'ok' | 'empty'> {
  const d = await payloadInput();
  const preview = text.trim().split('\n').slice(0, 3).join(' / ').slice(0, 160);
  if (useAi) {
    await addCoachMessage({ role: 'user', kind: 'text', text: `Importa este plan: ${preview}${text.length > 160 ? '…' : ''}` });
    try {
      const res = await withBusy('Leyendo tu plan', (p) => askForPlan({ task: 'import', text, payload: buildPayload('import', d) }, ctxOf(d), p));
      await coachSays({ kind: 'plan', text: res.reply || '¡Plan pasado a RUMBO! Revisa que esté todo bien antes de guardarlo, que yo también me equivoco.', proposal: res.proposal });
      return 'ok';
    } catch (e) {
      if (isAbort(e)) return 'ok';
      const local = parsePlanText(text, { library: d.custom });
      if (!local.proposal) {
        await errorLine(e);
        return 'ok';
      }
      await coachSays({ kind: 'plan', offline: true, proposal: local.proposal, review: local.review, text: `${coachErrorMessage(e)} Lo he leído en tu dispositivo: revisa los ejercicios marcados.` });
      return 'ok';
    }
  }
  const local = parsePlanText(text, { library: d.custom });
  if (!local.proposal) return 'empty';
  await addCoachMessage({ role: 'user', kind: 'text', text: `Importa este plan: ${preview}${text.length > 160 ? '…' : ''}` });
  await coachSays({
    kind: 'plan',
    offline: true,
    proposal: local.proposal,
    review: local.review,
    text: local.review.length
      ? `¡Leído! ${local.proposal.routines.length} ${local.proposal.routines.length === 1 ? 'rutina' : 'rutinas'}. Ojo a los ejercicios marcados: algunos no estaban en tu biblioteca o no estoy seguro de haberlos reconocido.`
      : `¡Leído! ${local.proposal.routines.length} ${local.proposal.routines.length === 1 ? 'rutina' : 'rutinas'}. Revísalas y guárdalas cuando quieras.`,
  });
  return 'ok';
}

export async function importFile(file: File, useAi: boolean): Promise<'ok' | 'empty'> {
  if (file.size > 2_000_000) throw new Error('El archivo es demasiado grande (máximo 2 MB).');
  const text = await file.text();
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    let raw: unknown;
    try {
      raw = JSON.parse(trimmed);
    } catch {
      throw new Error('El archivo no es un JSON válido.');
    }
    const proposal = await readPlanFile(raw);
    await addCoachMessage({ role: 'user', kind: 'text', text: `Importa el archivo «${file.name.slice(0, 60)}».` });
    await coachSays({ kind: 'plan', proposal, text: 'Este es el plan del archivo. Revísalo y, cuando quieras, lo guardamos con sus rutinas.' });
    return 'ok';
  }
  return importText(text, useAi);
}

// ── Applying ─────────────────────────────────────────────────────────────

export async function applyProposalMessage(m: CoachMessage, opts: ApplyOptions): Promise<void> {
  if (!m.proposal || m.id === undefined) return;
  await applyProposal(m.proposal, opts);
  await updateCoachMessage(m.id, { applied: { at: Date.now(), indexes: [] } });
}

export async function applyChangesMessage(m: CoachMessage, changes: PlanChange[], indexes: number[]): Promise<void> {
  if (m.id === undefined) return;
  await applyPlanChangesToDb(changes);
  await updateCoachMessage(m.id, { applied: { at: Date.now(), indexes } });
}

// ── During a session ─────────────────────────────────────────────────────

export interface AdaptAnswer {
  reply: string;
  changes: SessionChange[];
  offline: boolean;
}

export async function adaptSession(workoutId: number, reason: AdaptReason, note: string, focusUid: string | undefined, useAi: boolean): Promise<AdaptAnswer | null> {
  const d = await payloadInput();
  const w = d.workouts.find((x) => x.id === workoutId);
  if (!w) return null;
  const resolve = d.resolve;
  if (useAi) {
    try {
      const request: CoachRequest = {
        task: 'adapt',
        text: note || undefined,
        adapt: { reason, exerciseUid: focusUid },
        payload: buildPayload('adapt', d, { workout: w, resolve }),
      };
      const res = await withBusy('Ajustando tu sesión', (p) => askToAdapt(request, { knows: d.knows, session: w.exercises }, p));
      await addCoachMessage({ role: 'coach', kind: 'adapt', text: res.reply, sessionChanges: res.changes, workoutId });
      return { ...res, offline: false };
    } catch (e) {
      if (isAbort(e)) return null;
      const local = localAdapt(reason, w, resolve, focusUid);
      if (!local) throw e;
      return { ...local, reply: `${coachErrorMessage(e)} ${local.reply}`, offline: true };
    }
  }
  const local = localAdapt(reason, w, resolve, focusUid);
  return local ? { ...local, offline: true } : null;
}

export async function applySessionAnswer(workoutId: number, changes: SessionChange[]): Promise<void> {
  await mutateExercises(workoutId, (exercises) => applySessionChanges(changes, exercises, { uid }));
}
