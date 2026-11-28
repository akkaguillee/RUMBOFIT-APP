import { deleteAllData } from '@/db/repos/data';
import { KDF_ITERATIONS } from '@/domain/cloud/protocol';
import { ValidationError } from '@/domain/validation';
import { cloudApi } from './api';
import {
  accountId,
  importDataKey,
  isValidEmail,
  newDataKey,
  newRecoveryCode,
  normalizeEmail,
  parseRecoveryCode,
  passwordKeys,
  recoveryKeys,
  unwrapKey,
  WrongKeyError,
  wrapKey,
} from './crypto';
import { cloudDb, type Account } from './local';
import { joinAccount, runSync, startCloud, stopCloud } from './runtime';
import { setCloudHint, setCloudStatus } from './status';

/**
 * Creating an account, signing in on another device, recovering access with
 * the recovery code, and the account's settings. Every secret is derived on
 * the device; see crypto.ts.
 */

export const PASSWORD_MIN = 8;

/** What is wrong with a new password, or null. */
export function passwordProblem(password: string, email: string): string | null {
  if (password.length < PASSWORD_MIN) return `La contraseña debe tener al menos ${PASSWORD_MIN} caracteres.`;
  if (password.length > 256) return 'La contraseña es demasiado larga.';
  if (normalizeEmail(password) === normalizeEmail(email)) return 'La contraseña no puede ser tu email.';
  if (/^(.)\1+$/.test(password) || /^(?:0123456789|12345678|123456789|1234567890|password|contraseña|qwertyui)/i.test(password))
    return 'Esa contraseña es demasiado fácil de adivinar.';
  return null;
}

/** 0–4, for the strength meter. */
export function passwordStrength(password: string): number {
  if (!password) return 0;
  let kinds = 0;
  if (/[a-z]/.test(password)) kinds++;
  if (/[A-Z]/.test(password)) kinds++;
  if (/\d/.test(password)) kinds++;
  if (/[^A-Za-z0-9]/.test(password)) kinds++;
  const len = password.length;
  if (len < PASSWORD_MIN) return 1;
  if (len >= 16 || (len >= 12 && kinds >= 3)) return 4;
  if (len >= 12 || kinds >= 3) return 3;
  return 2;
}

function checkEmail(email: string): string {
  if (!isValidEmail(email)) throw new ValidationError('Escribe un email válido.');
  return normalizeEmail(email);
}

/**
 * Links this device to an account and starts syncing. 'fresh': a new account,
 * everything here goes up. 'join': read the account now. 'defer': only link;
 * the caller runs `joinAccount` when the person is ready (after seeing a code).
 */
async function link(account: Account, dek: CryptoKey, how: 'fresh' | 'join' | 'defer'): Promise<'done' | 'choice'> {
  const prev = await cloudDb.getMeta<Account>('account');
  stopCloud();
  if (prev && prev.uid === account.uid) {
    // The same account again (the session had ended): carry on where it was.
    await cloudDb.setMeta('account', account);
    await cloudDb.saveDataKey(dek);
    await startCloud();
    return (await cloudDb.getMeta<boolean>('choice')) ? 'choice' : 'done';
  }
  if (prev) await cloudDb.clearAll();
  await cloudDb.setMeta('account', account);
  await cloudDb.saveDataKey(dek);
  await cloudDb.setMeta('cursor', 0);
  setCloudHint(true);
  await startCloud({ join: false });
  if (how === 'fresh') {
    await cloudDb.setMeta('joined', true);
    // The first upload runs in the background while the recovery code is on screen.
    void runSync();
    return 'done';
  }
  return how === 'join' ? joinAccount() : 'done';
}

/** Creates the account. Returns the recovery code, shown once. */
export async function signUp(emailInput: string, password: string): Promise<{ recoveryCode: string }> {
  const email = checkEmail(emailInput);
  const problem = passwordProblem(password, email);
  if (problem) throw new ValidationError(problem);
  const id = await accountId(email);
  const { auth, kek } = await passwordKeys(email, password);
  const recoveryCode = newRecoveryCode();
  const { rc, kek: rcKek } = await recoveryKeys(email, parseRecoveryCode(recoveryCode)!);
  const raw = newDataKey();
  const keys = { pw: await wrapKey(raw, kek), rc: await wrapKey(raw, rcKek) };
  const info = await cloudApi.register({ id, auth, rc, keys, iter: KDF_ITERATIONS });
  const dek = await importDataKey(raw);
  raw.fill(0);
  await link({ email, id, uid: info.uid, createdAt: info.createdAt, iter: info.iter }, dek, 'fresh');
  return { recoveryCode };
}

/** Signs in on this device. 'choice' means the device has its own data and the person must pick how to combine it. */
export async function signIn(emailInput: string, password: string): Promise<'done' | 'choice'> {
  const email = checkEmail(emailInput);
  if (!password) throw new ValidationError('Escribe tu contraseña.');
  const id = await accountId(email);
  const { auth, kek } = await passwordKeys(email, password);
  const res = await cloudApi.login({ id, auth });
  let raw: Uint8Array;
  try {
    raw = await unwrapKey(res.pw, kek);
  } catch (e) {
    if (e instanceof WrongKeyError) throw new ValidationError('No se ha podido abrir la clave de tus datos. Vuelve a intentarlo.');
    throw e;
  }
  const dek = await importDataKey(raw);
  raw.fill(0);
  return link({ email, id, uid: res.uid, createdAt: res.createdAt, iter: res.iter }, dek, 'join');
}

/**
 * New password with the recovery code. The code is used up: a new one is
 * returned (shown once) and every other device has to sign in again. The
 * account's data is read by `join()`, once the new code has been seen.
 */
export async function recoverAccess(emailInput: string, code: string, newPassword: string): Promise<{ recoveryCode: string; join: () => Promise<'done' | 'choice'> }> {
  const email = checkEmail(emailInput);
  const bytes = parseRecoveryCode(code);
  if (!bytes) throw new ValidationError('El código no es válido. Revisa que tenga los 25 caracteres, tal como lo guardaste.');
  const problem = passwordProblem(newPassword, email);
  if (problem) throw new ValidationError(problem);
  const id = await accountId(email);
  const { rc, kek: rcKek } = await recoveryKeys(email, bytes);
  const start = await cloudApi.recoverStart({ id, rc });
  const raw = await unwrapKey(start.rcKey, rcKek);
  const { auth, kek } = await passwordKeys(email, newPassword);
  const recoveryCode = newRecoveryCode();
  const next = await recoveryKeys(email, parseRecoveryCode(recoveryCode)!);
  const keys = { pw: await wrapKey(raw, kek), rc: await wrapKey(raw, next.kek) };
  const info = await cloudApi.recoverFinish({ id, rc, auth, newRc: next.rc, keys });
  const dek = await importDataKey(raw);
  raw.fill(0);
  const linked = await link({ email, id, uid: info.uid, createdAt: info.createdAt, iter: info.iter }, dek, 'defer');
  const join = async () => ((await cloudDb.getMeta<boolean>('joined')) ? linked : joinAccount());
  return { recoveryCode, join };
}

async function currentAccount(): Promise<Account> {
  const a = await cloudDb.getMeta<Account>('account');
  if (!a) throw new ValidationError('No has iniciado sesión en este dispositivo.');
  return a;
}

/** Opens the data key with the password (which also checks the password on the device). */
async function rawKeyWith(account: Account, password: string): Promise<{ raw: Uint8Array; auth: string }> {
  const { auth, kek } = await passwordKeys(account.email, password);
  const me = await cloudApi.me();
  try {
    return { raw: await unwrapKey(me.pw, kek), auth };
  } catch (e) {
    if (e instanceof WrongKeyError) throw new ValidationError('La contraseña no es correcta.');
    throw e;
  }
}

/** Changes the password. The other devices stay signed out until they sign in with the new one. */
export async function changePassword(current: string, next: string): Promise<void> {
  const account = await currentAccount();
  const problem = passwordProblem(next, account.email);
  if (problem) throw new ValidationError(problem);
  if (current === next) throw new ValidationError('La nueva contraseña es igual a la actual.');
  const { raw, auth } = await rawKeyWith(account, current);
  const fresh = await passwordKeys(account.email, next);
  const pw = await wrapKey(raw, fresh.kek);
  raw.fill(0);
  await cloudApi.password({ auth, newAuth: fresh.auth, pw });
}

/** Replaces the recovery code (the old one stops working). Returns the new one, shown once. */
export async function replaceRecoveryCode(password: string): Promise<string> {
  const account = await currentAccount();
  const { raw, auth } = await rawKeyWith(account, password);
  const code = newRecoveryCode();
  const { rc, kek } = await recoveryKeys(account.email, parseRecoveryCode(code)!);
  const rcKey = await wrapKey(raw, kek);
  raw.fill(0);
  await cloudApi.recoveryCode({ auth, newRc: rc, rcKey });
  return code;
}

/**
 * Signs this device out. Its data stays on it (it is still the app's local
 * data) unless `wipe` is set, e.g. on a shared computer.
 */
export async function signOut(opts: { wipe: boolean }): Promise<void> {
  stopCloud();
  try {
    await cloudApi.logout();
  } catch {
    /* offline: the session simply expires on the server */
  }
  await cloudDb.clearAll();
  setCloudHint(false);
  setCloudStatus({ state: 'off' }, true);
  if (opts.wipe) await deleteAllData();
}

/** Deletes the account and everything stored for it on the server. This device keeps its data. */
export async function deleteAccount(password: string): Promise<void> {
  const account = await currentAccount();
  const { auth } = await passwordKeys(account.email, password);
  await cloudApi.deleteAccount(auth);
  stopCloud();
  await cloudDb.clearAll();
  setCloudHint(false);
  setCloudStatus({ state: 'off' }, true);
}
