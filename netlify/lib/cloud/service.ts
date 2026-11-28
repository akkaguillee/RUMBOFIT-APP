import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import {
  KDF_ITERATIONS,
  LIMITS,
  isAccountId,
  isCipher,
  isProof,
  isWrapped,
  type CipherAt,
  type LoginBody,
  type LoginResult,
  type PasswordBody,
  type PullResult,
  type PushResult,
  type RecoverFinishBody,
  type RecoverStartBody,
  type RecoverStartResult,
  type RecoveryCodeBody,
  type RegisterBody,
  type SessionInfo,
} from '../../../src/domain/cloud/protocol';
import { HttpError } from '../http';
import type { KV } from './store';

/**
 * Accounts, sessions and the encrypted change log of each account.
 *
 * Keys in the store:
 *   acct/<id>                 the account (id = hash of the email, computed on the device)
 *   lock/<id>/<kind>          failed attempts (password or recovery code)
 *   sess/<uid>/<hash>         a session (hash of the cookie's secret, never the secret)
 *   log/<uid>/b/<seq>         an encrypted batch of changes
 *   log/<uid>/s/<seq>         an encrypted snapshot of everything up to <seq>
 *
 * Sequence numbers are allocated with create-only writes: a device writes the
 * batch after the highest one it sees, and moves to the next number if
 * another device took it first. A number is only ever written once all lower
 * ones exist, so a device that has read up to N never misses a batch ≤ N.
 */

interface Account {
  v: 1;
  uid: string;
  iter: number;
  auth: { salt: string; hash: string };
  /** SHA-256 of the recovery proof (it carries 120 random bits, so a fast hash is enough). */
  rc: string;
  keys: { pw: string; rc: string };
  createdAt: number;
  updatedAt: number;
}

interface Lock {
  n: number;
  at: number;
  until: number;
}

interface Session {
  id: string;
  uid: string;
  at: number;
  last: number;
}

export interface Authed {
  session: Session;
  key: string;
}

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const MAX_FAILS = 8;
const LOCK_MS = 15 * 60_000;
const FAIL_WINDOW_MS = 60 * 60_000;
export const SESSION_TTL_MS = 180 * 24 * 3600_000;
const DAY = 24 * 3600_000;

const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const pad = (n: number) => String(n).padStart(12, '0');
const acctKey = (id: string) => `acct/${id}`;
const lockKey = (id: string, kind: 'pw' | 'rc') => `lock/${id}/${kind}`;
const sessPrefix = (uid: string) => `sess/${uid}/`;
const logPrefix = (uid: string) => `log/${uid}/`;
const batchKey = (uid: string, seq: number) => `log/${uid}/b/${pad(seq)}`;
const snapKey = (uid: string, seq: number) => `log/${uid}/s/${pad(seq)}`;

function hashProof(proof: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(Buffer.from(proof, 'base64'), salt, 32, SCRYPT, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

const equal = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);

/** Spends the same time as a real check, so an unknown email answers like a wrong password. */
const DUMMY_SALT = Buffer.alloc(16, 7);

const bad = (message = 'Solicitud no válida.') => new HttpError('bad_request', message, 400);
const WRONG = 'Email o contraseña incorrectos.';
const WRONG_CODE = 'Email o código de recuperación incorrectos.';

export class CloudService {
  constructor(
    private readonly kv: KV,
    private readonly clock: () => number = Date.now,
  ) {}

  // ── Accounts ─────────────────────────────────────────────────────────

  async register(body: RegisterBody): Promise<{ info: SessionInfo; cookie: string }> {
    if (!isAccountId(body.id) || !isProof(body.auth) || !isProof(body.rc) || !isWrapped(body.keys?.pw) || !isWrapped(body.keys?.rc)) throw bad();
    if (body.iter !== KDF_ITERATIONS) throw bad();
    const now = this.clock();
    const salt = randomBytes(16);
    const account: Account = {
      v: 1,
      uid: randomBytes(16).toString('hex'),
      iter: body.iter,
      auth: { salt: salt.toString('base64'), hash: (await hashProof(body.auth, salt)).toString('base64') },
      rc: sha256(Buffer.from(body.rc, 'base64')),
      keys: { pw: body.keys.pw, rc: body.keys.rc },
      createdAt: now,
      updatedAt: now,
    };
    const created = await this.kv.setJSON(acctKey(body.id), account, { onlyIfNew: true });
    if (!created) throw new HttpError('conflict', 'Ya existe una cuenta con este email. Inicia sesión.', 409);
    const cookie = await this.openSession(body.id, account.uid);
    return { info: { uid: account.uid, createdAt: now, iter: account.iter }, cookie };
  }

  async login(body: LoginBody): Promise<{ result: LoginResult; cookie: string }> {
    if (!isAccountId(body.id) || !isProof(body.auth)) throw bad();
    await this.assertNotLocked(body.id, 'pw');
    const entry = await this.kv.getJSON<Account>(acctKey(body.id));
    if (!entry) {
      await hashProof(body.auth, DUMMY_SALT);
      await this.recordFailure(body.id, 'pw');
      throw new HttpError('unauthorized', WRONG, 401);
    }
    const a = entry.value;
    if (!(await this.checkPassword(a, body.auth))) {
      await this.recordFailure(body.id, 'pw');
      throw new HttpError('unauthorized', WRONG, 401);
    }
    await this.kv.delete(lockKey(body.id, 'pw'));
    const cookie = await this.openSession(body.id, a.uid);
    return { result: { uid: a.uid, createdAt: a.createdAt, iter: a.iter, pw: a.keys.pw }, cookie };
  }

  /** First step of a recovery: the code proves who is asking and unlocks the data key wrapped by it. */
  async recoverStart(body: RecoverStartBody): Promise<RecoverStartResult> {
    if (!isAccountId(body.id) || !isProof(body.rc)) throw bad();
    const a = await this.checkRecovery(body.id, body.rc);
    return { rcKey: a.value.keys.rc, iter: a.value.iter };
  }

  /** Second step: a new password and a new recovery code. Every other device has to sign in again. */
  async recoverFinish(body: RecoverFinishBody): Promise<{ info: SessionInfo; cookie: string }> {
    if (!isAccountId(body.id) || !isProof(body.rc) || !isProof(body.auth) || !isProof(body.newRc) || !isWrapped(body.keys?.pw) || !isWrapped(body.keys?.rc)) throw bad();
    const entry = await this.checkRecovery(body.id, body.rc);
    const a = entry.value;
    const salt = randomBytes(16);
    const next: Account = {
      ...a,
      auth: { salt: salt.toString('base64'), hash: (await hashProof(body.auth, salt)).toString('base64') },
      rc: sha256(Buffer.from(body.newRc, 'base64')),
      keys: { pw: body.keys.pw, rc: body.keys.rc },
      updatedAt: this.clock(),
    };
    if (!(await this.kv.setJSON(acctKey(body.id), next, { onlyIfMatch: entry.etag }))) throw new HttpError('conflict', 'La cuenta ha cambiado mientras tanto. Vuelve a intentarlo.', 409);
    await this.kv.delete(lockKey(body.id, 'pw'));
    await this.revokeSessions(a.uid);
    const cookie = await this.openSession(body.id, a.uid);
    return { info: { uid: a.uid, createdAt: a.createdAt, iter: a.iter }, cookie };
  }

  async changePassword(auth: Authed, body: PasswordBody): Promise<void> {
    if (!isProof(body.auth) || !isProof(body.newAuth) || !isWrapped(body.pw)) throw bad();
    const entry = await this.accountFor(auth);
    await this.assertNotLocked(auth.session.id, 'pw');
    if (!(await this.checkPassword(entry.value, body.auth))) {
      await this.recordFailure(auth.session.id, 'pw');
      throw new HttpError('unauthorized', 'La contraseña actual no es correcta.', 401);
    }
    const salt = randomBytes(16);
    const next: Account = {
      ...entry.value,
      auth: { salt: salt.toString('base64'), hash: (await hashProof(body.newAuth, salt)).toString('base64') },
      keys: { ...entry.value.keys, pw: body.pw },
      updatedAt: this.clock(),
    };
    if (!(await this.kv.setJSON(acctKey(auth.session.id), next, { onlyIfMatch: entry.etag }))) throw new HttpError('conflict', 'La cuenta ha cambiado mientras tanto. Vuelve a intentarlo.', 409);
    await this.revokeSessions(entry.value.uid, auth.key);
  }

  async rotateRecoveryCode(auth: Authed, body: RecoveryCodeBody): Promise<void> {
    if (!isProof(body.auth) || !isProof(body.newRc) || !isWrapped(body.rcKey)) throw bad();
    const entry = await this.accountFor(auth);
    await this.assertNotLocked(auth.session.id, 'pw');
    if (!(await this.checkPassword(entry.value, body.auth))) {
      await this.recordFailure(auth.session.id, 'pw');
      throw new HttpError('unauthorized', 'La contraseña no es correcta.', 401);
    }
    const next: Account = {
      ...entry.value,
      rc: sha256(Buffer.from(body.newRc, 'base64')),
      keys: { ...entry.value.keys, rc: body.rcKey },
      updatedAt: this.clock(),
    };
    if (!(await this.kv.setJSON(acctKey(auth.session.id), next, { onlyIfMatch: entry.etag }))) throw new HttpError('conflict', 'La cuenta ha cambiado mientras tanto. Vuelve a intentarlo.', 409);
  }

  /** Deletes the account, its sessions and every byte of its data. */
  async deleteAccount(auth: Authed, proof: string): Promise<void> {
    if (!isProof(proof)) throw bad();
    const entry = await this.accountFor(auth);
    await this.assertNotLocked(auth.session.id, 'pw');
    if (!(await this.checkPassword(entry.value, proof))) {
      await this.recordFailure(auth.session.id, 'pw');
      throw new HttpError('unauthorized', 'La contraseña no es correcta.', 401);
    }
    const uid = entry.value.uid;
    await this.deleteKeys(await this.kv.list(logPrefix(uid)));
    await this.kv.delete(acctKey(auth.session.id));
    await this.deleteKeys([lockKey(auth.session.id, 'pw'), lockKey(auth.session.id, 'rc')]);
    await this.revokeSessions(uid);
  }

  // ── Sessions ─────────────────────────────────────────────────────────

  /** Returns the cookie value: `<uid>.<secret>`. Only a hash of the secret is stored. */
  private async openSession(id: string, uid: string): Promise<string> {
    const secret = randomBytes(32).toString('base64url');
    const now = this.clock();
    const session: Session = { id, uid, at: now, last: now };
    await this.kv.setJSON(`${sessPrefix(uid)}${sha256(secret)}`, session);
    return `${uid}.${secret}`;
  }

  /** Checks a session cookie. Sessions last 180 days from their last use. */
  async authenticate(cookie: string | undefined): Promise<Authed> {
    const m = /^([0-9a-f]{32})\.([A-Za-z0-9_-]{43})$/.exec(cookie ?? '');
    if (!m) throw new HttpError('unauthorized', 'Inicia sesión para sincronizar.', 401);
    const key = `${sessPrefix(m[1]!)}${sha256(m[2]!)}`;
    const entry = await this.kv.getJSON<Session>(key);
    const now = this.clock();
    if (!entry || entry.value.uid !== m[1] || entry.value.last + SESSION_TTL_MS < now) {
      if (entry) await this.kv.delete(key);
      throw new HttpError('unauthorized', 'La sesión ha caducado. Vuelve a iniciar sesión.', 401);
    }
    const session = entry.value;
    if (now - session.last > DAY) {
      session.last = now;
      await this.kv.setJSON(key, session);
    }
    return { session, key };
  }

  async logout(auth: Authed): Promise<void> {
    await this.kv.delete(auth.key);
  }

  /** The wrapped data key is only useful with the password, which the server never has. */
  async me(auth: Authed): Promise<LoginResult> {
    const a = (await this.accountFor(auth)).value;
    return { uid: a.uid, createdAt: a.createdAt, iter: a.iter, pw: a.keys.pw };
  }

  private async revokeSessions(uid: string, keep?: string): Promise<void> {
    await this.deleteKeys((await this.kv.list(sessPrefix(uid))).filter((k) => k !== keep));
  }

  private async accountFor(auth: Authed) {
    const entry = await this.kv.getJSON<Account>(acctKey(auth.session.id));
    if (!entry || entry.value.uid !== auth.session.uid) {
      await this.kv.delete(auth.key);
      throw new HttpError('unauthorized', 'Esta cuenta ya no existe.', 401);
    }
    return entry;
  }

  // ── Throttling ───────────────────────────────────────────────────────

  private async checkPassword(a: Account, proof: string): Promise<boolean> {
    return equal(await hashProof(proof, Buffer.from(a.auth.salt, 'base64')), Buffer.from(a.auth.hash, 'base64'));
  }

  private async checkRecovery(id: string, proof: string) {
    await this.assertNotLocked(id, 'rc');
    const entry = await this.kv.getJSON<Account>(acctKey(id));
    const given = Buffer.from(sha256(Buffer.from(proof, 'base64')), 'hex');
    if (!entry || !equal(given, Buffer.from(entry.value.rc, 'hex'))) {
      await this.recordFailure(id, 'rc');
      throw new HttpError('unauthorized', WRONG_CODE, 401);
    }
    await this.kv.delete(lockKey(id, 'rc'));
    return entry;
  }

  private async assertNotLocked(id: string, kind: 'pw' | 'rc'): Promise<void> {
    const lock = (await this.kv.getJSON<Lock>(lockKey(id, kind)))?.value;
    const now = this.clock();
    if (lock && lock.until > now) {
      const min = Math.max(1, Math.ceil((lock.until - now) / 60_000));
      throw new HttpError('rate_limited', `Demasiados intentos. Espera ${min} min antes de volver a probar.`, 429);
    }
  }

  /** Eight failures within an hour lock that kind of attempt for 15 minutes. */
  private async recordFailure(id: string, kind: 'pw' | 'rc'): Promise<void> {
    const now = this.clock();
    const prev = (await this.kv.getJSON<Lock>(lockKey(id, kind)))?.value;
    const fresh = prev && now - prev.at < FAIL_WINDOW_MS ? prev.n : 0;
    const n = fresh + 1;
    await this.kv.setJSON(lockKey(id, kind), n >= MAX_FAILS ? { n: 0, at: now, until: now + LOCK_MS } : { n, at: now, until: 0 });
  }

  // ── The change log ───────────────────────────────────────────────────

  private async readLog(uid: string): Promise<{ batches: number[]; snap: number; snaps: number[]; head: number }> {
    const batches: number[] = [];
    const snaps: number[] = [];
    for (const key of await this.kv.list(logPrefix(uid))) {
      const m = /\/(b|s)\/(\d{12})$/.exec(key);
      if (!m) continue;
      (m[1] === 'b' ? batches : snaps).push(Number(m[2]));
    }
    batches.sort((a, b) => a - b);
    snaps.sort((a, b) => a - b);
    const snap = snaps.at(-1) ?? 0;
    return { batches, snaps, snap, head: Math.max(batches.at(-1) ?? 0, snap) };
  }

  async pull(uid: string, since: number): Promise<PullResult> {
    if (!Number.isSafeInteger(since) || since < 0) throw bad();
    // A compaction running at the same time can delete a batch between the
    // listing and the read: start over (the snapshot then covers it).
    for (let attempt = 0; attempt < 3; attempt++) {
      const log = await this.readLog(uid);
      const now = this.clock();
      const pending = log.batches.filter((s) => s > log.snap).length;
      const out: PullResult = { seq: since, now, batches: [], more: false, compact: pending > LIMITS.compactAfter };
      if (since > log.head) return { ...out, seq: log.head, reset: true };
      let from = since;
      let chars = 0;
      if (log.snap > since) {
        const data = await this.kv.getText(snapKey(uid, log.snap));
        if (data === null) continue;
        out.snapshot = { seq: log.snap, data };
        out.seq = from = log.snap;
        chars += data.length;
      }
      const want = log.batches.filter((s) => s > from);
      let missing = false;
      outer: for (let i = 0; i < want.length; i += 8) {
        const seqs = want.slice(i, i + 8);
        const texts = await Promise.all(seqs.map((s) => this.kv.getText(batchKey(uid, s))));
        for (let j = 0; j < seqs.length; j++) {
          const data = texts[j];
          if (data === null || data === undefined) {
            missing = true;
            break outer;
          }
          if (chars + data.length > LIMITS.pullChars && (out.batches.length || out.snapshot)) {
            out.more = true;
            break outer;
          }
          chars += data.length;
          out.batches.push({ seq: seqs[j]!, data } satisfies CipherAt);
          out.seq = seqs[j]!;
        }
      }
      if (missing) continue;
      return out;
    }
    throw new HttpError('conflict', 'Los datos se están reorganizando. Vuelve a intentarlo.', 409);
  }

  async push(uid: string, data: unknown): Promise<PushResult> {
    if (!isCipher(data, LIMITS.pushChars)) throw new HttpError('too_large', 'Lote de cambios no válido o demasiado grande.', 413);
    const log = await this.readLog(uid);
    if (log.batches.filter((s) => s > log.snap).length >= LIMITS.maxPending) throw new HttpError('conflict', 'Hay que compactar los datos antes de seguir.', 409);
    let seq = log.head + 1;
    for (let i = 0; i < 24; i++, seq++) {
      if (await this.kv.setText(batchKey(uid, seq), data, { onlyIfNew: true })) return { seq, now: this.clock() };
    }
    throw new HttpError('conflict', 'Demasiados cambios a la vez. Vuelve a intentarlo.', 409);
  }

  /**
   * Stores a snapshot of everything up to `seq` (made by a device that had
   * read exactly that far, with nothing of its own left to send) and drops
   * the batches it covers.
   */
  async snapshot(uid: string, seq: unknown, data: unknown): Promise<{ stored: boolean }> {
    if (!Number.isSafeInteger(seq) || (seq as number) < 1) throw bad();
    if (!isCipher(data, LIMITS.snapshotChars)) throw new HttpError('too_large', 'Copia no válida o demasiado grande.', 413);
    const at = seq as number;
    const log = await this.readLog(uid);
    if (at > log.head || at <= log.snap) return { stored: false };
    if (!(await this.kv.setText(snapKey(uid, at), data, { onlyIfNew: true }))) return { stored: false };
    await this.deleteKeys([...log.snaps.filter((s) => s < at).map((s) => snapKey(uid, s)), ...log.batches.filter((s) => s <= at).map((s) => batchKey(uid, s))]);
    return { stored: true };
  }

  private async deleteKeys(keys: string[]): Promise<void> {
    for (let i = 0; i < keys.length; i += 16) await Promise.all(keys.slice(i, i + 16).map((k) => this.kv.delete(k)));
  }
}
