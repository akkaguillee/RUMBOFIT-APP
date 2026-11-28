import { LIMITS, type LoginResult, type PasswordBody, type RecoverFinishBody, type RecoverStartBody, type RecoveryCodeBody, type RegisterBody, type SessionInfo } from '../../../src/domain/cloud/protocol';
import { assertSameSite, fail, HttpError, readJson } from '../http';
import { CloudService, SESSION_TTL_MS } from './service';
import type { KV } from './store';

/**
 * HTTP for the cloud: `POST /.netlify/functions/cloud-auth?op=…` and
 * `GET|POST /.netlify/functions/cloud-sync?op=…`.
 *
 * The session travels in an HttpOnly, Secure, SameSite=Strict cookie scoped
 * to the functions, so page scripts can never read it and other sites can
 * never send it. Every request must also come from this site (Origin check).
 */

export const COOKIE = 'rumbo_cloud';
const COOKIE_PATH = '/.netlify/functions/';

const HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

function reply(body: unknown, opts: { status?: number; cookie?: string | null } = {}): Response {
  const headers = new Headers(HEADERS);
  if (opts.cookie !== undefined) {
    const value = opts.cookie ?? '';
    const age = opts.cookie ? Math.floor(SESSION_TTL_MS / 1000) : 0;
    headers.append('set-cookie', `${COOKIE}=${value}; Path=${COOKIE_PATH}; Max-Age=${age}; HttpOnly; Secure; SameSite=Strict`);
  }
  return new Response(JSON.stringify(body), { status: opts.status ?? 200, headers });
}

export function readCookie(req: Request): string | undefined {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === COOKIE) return rest.join('=');
  }
  return undefined;
}

async function run(req: Request, op: () => Promise<Response>): Promise<Response> {
  try {
    assertSameSite(req);
    return await op();
  } catch (e) {
    if (e instanceof HttpError) {
      // A dead session also clears the cookie, so the app can tell at once.
      return e.status === 401 && readCookie(req) ? reply({ ok: false, error: { code: e.code, message: e.message } }, { status: 401, cookie: null }) : fail(e.code, e.message, e.status);
    }
    console.error('[cloud] unexpected error', e instanceof Error ? e.message : e);
    return fail('upstream', 'El servicio de sincronización no responde. Inténtalo más tarde.', 502);
  }
}

const opOf = (req: Request) => new URL(req.url).searchParams.get('op') ?? '';
const post = (req: Request) => {
  if (req.method !== 'POST') throw new HttpError('method', 'Método no permitido.', 405);
};
const body = async <T>(req: Request, max = 8_000) => (await readJson(req, max, 'Solicitud demasiado grande.')) as T;

/** Sign up, sign in, recovery, password and account changes. */
export function authRoute(req: Request, kv: KV, clock?: () => number): Promise<Response> {
  return run(req, async () => {
    post(req);
    const svc = new CloudService(kv, clock);
    switch (opOf(req)) {
      case 'register': {
        const { info, cookie } = await svc.register(await body<RegisterBody>(req));
        return reply({ ok: true, ...info } satisfies { ok: true } & SessionInfo, { cookie });
      }
      case 'login': {
        const { result, cookie } = await svc.login(await body(req));
        return reply({ ok: true, ...result } satisfies { ok: true } & LoginResult, { cookie });
      }
      case 'recover-start':
        return reply({ ok: true, ...(await svc.recoverStart(await body<RecoverStartBody>(req))) });
      case 'recover-finish': {
        const { info, cookie } = await svc.recoverFinish(await body<RecoverFinishBody>(req));
        return reply({ ok: true, ...info }, { cookie });
      }
      case 'logout': {
        try {
          await svc.logout(await svc.authenticate(readCookie(req)));
        } catch (e) {
          if (!(e instanceof HttpError) || e.status !== 401) throw e;
        }
        return reply({ ok: true }, { cookie: null });
      }
      case 'password': {
        const auth = await svc.authenticate(readCookie(req));
        await svc.changePassword(auth, await body<PasswordBody>(req));
        return reply({ ok: true });
      }
      case 'recovery-code': {
        const auth = await svc.authenticate(readCookie(req));
        await svc.rotateRecoveryCode(auth, await body<RecoveryCodeBody>(req));
        return reply({ ok: true });
      }
      case 'delete': {
        const auth = await svc.authenticate(readCookie(req));
        await svc.deleteAccount(auth, (await body<{ auth?: unknown }>(req)).auth as string);
        return reply({ ok: true }, { cookie: null });
      }
      default:
        throw new HttpError('not_found', 'Operación desconocida.', 404);
    }
  });
}

/** The session check and the encrypted change log. */
export function syncRoute(req: Request, kv: KV, clock?: () => number): Promise<Response> {
  return run(req, async () => {
    const svc = new CloudService(kv, clock);
    const op = opOf(req);
    if (op === 'status' && req.method === 'GET') return reply({ ok: true });
    const auth = await svc.authenticate(readCookie(req));
    const uid = auth.session.uid;
    switch (op) {
      case 'me':
        return reply({ ok: true, ...(await svc.me(auth)) });
      case 'pull': {
        if (req.method !== 'GET') throw new HttpError('method', 'Método no permitido.', 405);
        const since = Number(new URL(req.url).searchParams.get('since') ?? '0');
        return reply({ ok: true, ...(await svc.pull(uid, since)) });
      }
      case 'push': {
        post(req);
        const b = await body<{ data?: unknown }>(req, LIMITS.pushChars + 200);
        return reply({ ok: true, ...(await svc.push(uid, b.data)) });
      }
      case 'snapshot': {
        post(req);
        const b = await body<{ seq?: unknown; data?: unknown }>(req, LIMITS.snapshotChars + 200);
        return reply({ ok: true, ...(await svc.snapshot(uid, b.seq, b.data)) });
      }
      default:
        throw new HttpError('not_found', 'Operación desconocida.', 404);
    }
  });
}
