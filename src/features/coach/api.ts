import { validateDebrief, validatePlanChanges, validateSessionChanges, type PlanState } from '@/domain/coach/changes';
import type { CoachRequest } from '@/domain/coach/payload';
import type { Debrief, PlanChange, SessionChange } from '@/domain/coach/types';
import { validateProposal, type PlanProposal } from '@/domain/plan/proposal';
import type { WorkoutExercise } from '@/domain/types';

/**
 * Calls to the coach on the RUMBO server. The answer streams in as JSON lines
 * (pings while the coach thinks, then the result) and is validated again on
 * the device with the same rules the server used before anything is shown.
 */

export type CoachErrorCode =
  | 'offline'
  | 'unavailable'
  | 'not_configured'
  | 'rate_limited'
  | 'timeout'
  | 'refused'
  | 'bad_request'
  | 'upstream'
  | 'aborted'
  | 'invalid';

export class CoachApiError extends Error {
  constructor(
    readonly code: CoachErrorCode,
    message: string,
  ) {
    super(message);
  }
}

const BASE = '/.netlify/functions';
const STANDALONE = import.meta.env.MODE === 'standalone';

const MESSAGES: Record<CoachErrorCode, string> = {
  offline: 'Uy, sin conexión. Para la IA necesito internet; el creador de planes funciona sin ella.',
  unavailable: 'El coach no está disponible en esta versión de RUMBO.',
  not_configured: 'El coach con IA aún no está configurado en el servidor de RUMBO.',
  rate_limited: '¡Para, para, que me mareo! Muchas consultas seguidas: espera un minuto y vuelve a probar.',
  timeout: 'Me he quedado pensando demasiado rato. Inténtalo de nuevo.',
  refused: 'El coach no puede ayudar con esta petición.',
  bad_request: 'La petición no es válida.',
  upstream: 'Uy, algo no ha ido bien por mi lado. Inténtalo de nuevo.',
  aborted: 'Consulta cancelada.',
  invalid: 'Me he liado con la respuesta. Inténtalo de nuevo.',
};

const KNOWN = new Set(Object.keys(MESSAGES));

const errorOf = (code: unknown, message?: unknown) => {
  const c = typeof code === 'string' && KNOWN.has(code) ? (code as CoachErrorCode) : 'upstream';
  return new CoachApiError(c, typeof message === 'string' && message ? message : MESSAGES[c]);
};

export const coachErrorMessage = (e: unknown) => (e instanceof CoachApiError ? e.message : MESSAGES.upstream);

/** Whether the server has the AI coach switched on (false when offline or not deployed). */
export async function coachStatus(signal?: AbortSignal): Promise<{ ai: boolean }> {
  if (STANDALONE) return { ai: false };
  try {
    const res = await fetch(`${BASE}/coach-status`, { signal, headers: { accept: 'application/json' } });
    if (!res.ok) return { ai: false };
    const body = (await res.json()) as { ai?: unknown };
    return { ai: body.ai === true };
  } catch {
    return { ai: false };
  }
}

async function call(request: CoachRequest, onProgress?: (seconds: number) => void, signal?: AbortSignal): Promise<Record<string, unknown>> {
  if (STANDALONE) throw new CoachApiError('unavailable', MESSAGES.unavailable);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new CoachApiError('offline', MESSAGES.offline);
  let res: Response;
  try {
    res = await fetch(`${BASE}/coach`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/x-ndjson' },
      body: JSON.stringify(request),
      signal,
    });
  } catch (e) {
    if (signal?.aborted) throw new CoachApiError('aborted', MESSAGES.aborted);
    throw new CoachApiError('offline', e instanceof Error && /network|fetch/i.test(e.message) ? MESSAGES.offline : MESSAGES.upstream);
  }
  if (!res.ok || !res.body) {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* not JSON */
    }
    const err = (body as { error?: { code?: unknown; message?: unknown } } | null)?.error;
    if (err) throw errorOf(err.code, err.message);
    if (res.status === 404 || res.status === 405) throw new CoachApiError('unavailable', MESSAGES.unavailable);
    if (res.status === 429) throw new CoachApiError('rate_limited', MESSAGES.rate_limited);
    if (res.status === 504) throw new CoachApiError('timeout', MESSAGES.timeout);
    throw new CoachApiError('upstream', MESSAGES.upstream);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line) continue;
        let msg: { t?: string; s?: number; data?: unknown; code?: unknown; message?: unknown };
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.t === 'ping' && typeof msg.s === 'number') onProgress?.(msg.s);
        else if (msg.t === 'error') throw errorOf(msg.code, msg.message);
        else if (msg.t === 'result' && msg.data && typeof msg.data === 'object') return msg.data as Record<string, unknown>;
      }
    }
  } catch (e) {
    if (e instanceof CoachApiError) throw e;
    if (signal?.aborted) throw new CoachApiError('aborted', MESSAGES.aborted);
    throw new CoachApiError('timeout', 'La conexión se cortó mientras el coach pensaba. Inténtalo de nuevo.');
  }
  throw new CoachApiError('timeout', 'La conexión se cortó mientras el coach pensaba. Inténtalo de nuevo.');
}

const reply = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 2000) : '');

export interface Ctx {
  knows: (id: string) => boolean;
  planState?: PlanState;
  session?: readonly WorkoutExercise[];
}

export async function askForPlan(request: CoachRequest, ctx: Ctx, onProgress?: (s: number) => void, signal?: AbortSignal): Promise<{ reply: string; proposal: PlanProposal }> {
  const data = await call(request, onProgress, signal);
  const res = validateProposal(data.proposal, ctx);
  if (!res.ok) throw new CoachApiError('invalid', MESSAGES.invalid);
  return { reply: reply(data.reply), proposal: res.proposal };
}

export async function askForChanges(
  request: CoachRequest,
  ctx: Ctx,
  onProgress?: (s: number) => void,
  signal?: AbortSignal,
): Promise<{ reply: string; suggest: string; changes: PlanChange[] }> {
  const data = await call(request, onProgress, signal);
  const res = validatePlanChanges(data.changes ?? [], ctx.planState ?? { templates: [], plan: [] }, ctx.knows);
  if (!res.ok) throw new CoachApiError('invalid', MESSAGES.invalid);
  return { reply: reply(data.reply), suggest: typeof data.suggest === 'string' ? data.suggest : 'none', changes: res.value };
}

export async function askForDebrief(request: CoachRequest, onProgress?: (s: number) => void, signal?: AbortSignal): Promise<Debrief> {
  const data = await call(request, onProgress, signal);
  const res = validateDebrief(data.debrief);
  if (!res.ok) throw new CoachApiError('invalid', MESSAGES.invalid);
  return res.value;
}

export async function askToAdapt(request: CoachRequest, ctx: Ctx, onProgress?: (s: number) => void, signal?: AbortSignal): Promise<{ reply: string; changes: SessionChange[] }> {
  const data = await call(request, onProgress, signal);
  const res = validateSessionChanges(data.changes ?? [], ctx.session ?? [], ctx.knows);
  if (!res.ok) throw new CoachApiError('invalid', MESSAGES.invalid);
  return { reply: reply(data.reply), changes: res.value };
}
