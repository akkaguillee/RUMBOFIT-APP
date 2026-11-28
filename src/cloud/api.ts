import type {
  LoginBody,
  LoginResult,
  PasswordBody,
  PullResult,
  PushResult,
  RecoverFinishBody,
  RecoverStartBody,
  RecoverStartResult,
  RecoveryCodeBody,
  RegisterBody,
  SessionInfo,
} from '@/domain/cloud/protocol';

/** Calls to the cloud functions. The session cookie is HttpOnly: this code never sees it. */

const BASE = '/.netlify/functions';

export class CloudError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** No connection (or the server could not be reached at all). */
export class OfflineError extends Error {
  constructor() {
    super('Sin conexión. Se sincronizará en cuanto vuelvas a tener internet.');
  }
}

/** The cloud functions are not part of this build or deploy. */
export const isMissing = (e: unknown) => e instanceof CloudError && e.code === 'missing';

type Fetch = (input: string, init: RequestInit) => Promise<Response>;

async function call<T>(
  fetchFn: Fetch,
  fn: 'cloud-auth' | 'cloud-sync',
  op: string,
  init: { method?: 'GET' | 'POST'; body?: unknown; query?: string; keepalive?: boolean } = {},
): Promise<T> {
  const method = init.method ?? 'POST';
  let res: Response;
  try {
    res = await fetchFn(`${BASE}/${fn}?op=${op}${init.query ?? ''}`, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      keepalive: init.keepalive,
      headers: init.body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new OfflineError();
  }
  let data: { ok?: boolean; error?: { code?: string; message?: string } } & Record<string, unknown>;
  try {
    data = await res.json();
  } catch {
    // Netlify answers 404 and a dev or preview server answers with the app's HTML when the functions are not there.
    if (res.status === 404 || (res.headers.get('content-type') ?? '').includes('text/html')) throw new CloudError('missing', 'La sincronización no está disponible en esta versión de RUMBO.', 404);
    throw new CloudError('upstream', 'El servicio de sincronización no responde. Inténtalo más tarde.', res.status || 502);
  }
  if (!res.ok || data.ok !== true) {
    throw new CloudError(data.error?.code ?? 'upstream', data.error?.message ?? 'No se ha podido completar la operación.', res.status);
  }
  return data as T;
}

/** `fetchFn` is replaceable so the tests can talk to the real handlers in memory. */
export function createCloudApi(fetchFn: Fetch = (input, init) => fetch(input, init)) {
  const c = <T>(fn: 'cloud-auth' | 'cloud-sync', op: string, init?: Parameters<typeof call>[3]) => call<T>(fetchFn, fn, op, init);
  return {
    status: () => c<{ ok: true }>('cloud-sync', 'status', { method: 'GET' }),
    register: (body: RegisterBody) => c<SessionInfo>('cloud-auth', 'register', { body }),
    login: (body: LoginBody) => c<LoginResult>('cloud-auth', 'login', { body }),
    recoverStart: (body: RecoverStartBody) => c<RecoverStartResult>('cloud-auth', 'recover-start', { body }),
    recoverFinish: (body: RecoverFinishBody) => c<SessionInfo>('cloud-auth', 'recover-finish', { body }),
    logout: () => c<{ ok: true }>('cloud-auth', 'logout', { body: {} }),
    password: (body: PasswordBody) => c<{ ok: true }>('cloud-auth', 'password', { body }),
    recoveryCode: (body: RecoveryCodeBody) => c<{ ok: true }>('cloud-auth', 'recovery-code', { body }),
    deleteAccount: (auth: string) => c<{ ok: true }>('cloud-auth', 'delete', { body: { auth } }),
    /** The session's account, with the data key wrapped by the password key (useless without the password). */
    me: () => c<LoginResult>('cloud-sync', 'me', { method: 'GET' }),
    pull: (since: number) => c<PullResult>('cloud-sync', 'pull', { method: 'GET', query: `&since=${since}` }),
    push: (data: string, keepalive = false) => c<PushResult>('cloud-sync', 'push', { body: { data }, keepalive }),
    snapshot: (seq: number, data: string) => c<{ stored: boolean }>('cloud-sync', 'snapshot', { body: { seq, data } }),
  };
}

export type CloudApi = ReturnType<typeof createCloudApi>;

export const cloudApi = createCloudApi();
