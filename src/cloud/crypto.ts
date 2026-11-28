import { KDF_ITERATIONS } from '@/domain/cloud/protocol';

/**
 * End-to-end encryption for the cloud, with the browser's WebCrypto only.
 *
 *   password ─PBKDF2-SHA256 (600 000 rounds, salted with the email)→ master
 *   master ─HKDF→ auth   (sent to the server, which stores only a scrypt hash of it)
 *   master ─HKDF→ kek    (never leaves the device)
 *
 *   recovery code (120 random bits) ─HKDF→ rcAuth (sent) and rcKek (kept)
 *
 * A random data key (AES-256-GCM) encrypts every change. The server keeps it
 * only wrapped by `kek` and by `rcKek`, so without the password or the
 * recovery code nobody can read the data — not even the server.
 */

const te = new TextEncoder();
const td = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;
/** WebCrypto wants an ArrayBuffer-backed view. */
const buf = (b: Uint8Array): Uint8Array<ArrayBuffer> => (b.buffer instanceof ArrayBuffer ? (b as Uint8Array<ArrayBuffer>) : new Uint8Array(b));

export function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const random = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));

export const normalizeEmail = (email: string) => email.trim().toLowerCase();
export const isValidEmail = (email: string) => {
  const e = normalizeEmail(email);
  return e.length <= 254 && /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(e);
};

/** The account's id on the server: a hash of the email, so the email itself is never stored. */
export async function accountId(email: string): Promise<string> {
  const digest = new Uint8Array(await subtle().digest('SHA-256', te.encode(`rumbo-cloud/v1/account:${normalizeEmail(email)}`)));
  return [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hkdfBase(secret: Uint8Array): Promise<CryptoKey> {
  return subtle().importKey('raw', buf(secret), 'HKDF', false, ['deriveBits', 'deriveKey']);
}

const hkdf = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: te.encode(info) });

async function proofAndKek(base: CryptoKey, label: string): Promise<{ proof: string; kek: CryptoKey }> {
  const proof = new Uint8Array(await subtle().deriveBits(hkdf(`rumbo/v1/${label}-auth`), base, 256));
  const kek = await subtle().deriveKey(hkdf(`rumbo/v1/${label}-kek`), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return { proof: toB64(proof), kek };
}

/** Slow on purpose (about a second on a phone): each guess of a password costs the same. */
export async function passwordKeys(email: string, password: string, iterations = KDF_ITERATIONS): Promise<{ auth: string; kek: CryptoKey }> {
  const pw = await subtle().importKey('raw', te.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const master = new Uint8Array(
    await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: te.encode(`rumbo-cloud/v1/salt:${normalizeEmail(email)}`), iterations }, pw, 256),
  );
  const { proof, kek } = await proofAndKek(await hkdfBase(master), 'pw');
  master.fill(0);
  return { auth: proof, kek };
}

// ── Recovery code ──────────────────────────────────────────────────────
// 24 Crockford base32 characters (120 random bits) plus a check character,
// shown as five groups of five: easy to read aloud, no 0/O or 1/I mix-ups.

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

function checkChar(values: number[]): string {
  let sum = 0;
  values.forEach((v, i) => (sum += (i + 1) * v));
  return ALPHABET[sum % 31]!;
}

export function newRecoveryCode(): string {
  const bytes = random(15);
  let bits = 0;
  let acc = 0;
  const values: number[] = [];
  for (const b of bytes) {
    acc = (acc << 8) | b;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      values.push((acc >> bits) & 31);
    }
  }
  const chars = values.map((v) => ALPHABET[v]!).join('') + checkChar(values);
  return chars.match(/.{5}/g)!.join('-');
}

/** Accepts the code with or without dashes or spaces, in any case. Returns its 15 bytes, or null if it is not a valid code. */
export function parseRecoveryCode(input: string): Uint8Array | null {
  const clean = input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (clean.length !== 25) return null;
  const values: number[] = [];
  for (const ch of clean.slice(0, 24)) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) return null;
    values.push(v);
  }
  if (checkChar(values) !== clean[24]) return null;
  const out = new Uint8Array(15);
  let acc = 0;
  let bits = 0;
  let i = 0;
  for (const v of values) {
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out[i++] = (acc >> bits) & 0xff;
    }
  }
  return out;
}

export async function recoveryKeys(email: string, codeBytes: Uint8Array): Promise<{ rc: string; kek: CryptoKey }> {
  const secret = new Uint8Array([...te.encode(`rumbo-cloud/v1/rc:${normalizeEmail(email)}:`), ...codeBytes]);
  const { proof, kek } = await proofAndKek(await hkdfBase(secret), 'rc');
  secret.fill(0);
  return { rc: proof, kek };
}

// ── The data key ───────────────────────────────────────────────────────

export function newDataKey(): Uint8Array<ArrayBuffer> {
  return random(32);
}

/** IV (12 bytes) + the key encrypted with AES-GCM (32 + 16 bytes), in base64. */
export async function wrapKey(raw: Uint8Array, kek: CryptoKey): Promise<string> {
  const iv = random(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: te.encode('rumbo/v1/dek') }, kek, buf(raw)));
  return toB64(new Uint8Array([...iv, ...ct]));
}

export class WrongKeyError extends Error {
  constructor() {
    super('No se ha podido descifrar la clave de tus datos.');
  }
}

export async function unwrapKey(wrapped: string, kek: CryptoKey): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = fromB64(wrapped);
  try {
    return new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: te.encode('rumbo/v1/dek') }, kek, bytes.subarray(12)));
  } catch {
    throw new WrongKeyError();
  }
}

/** The key used day to day: it can encrypt and decrypt but can never be read back by any script. */
export function importDataKey(raw: Uint8Array): Promise<CryptoKey> {
  return subtle().importKey('raw', buf(raw), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// ── Payloads ───────────────────────────────────────────────────────────
// [version 1][flags: 1 = gzip][IV 12][AES-GCM ciphertext], in base64. The
// associated data ties each payload to its account and kind, so the server
// cannot pass one account's data off as another's.

const canGzip = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([buf(bytes)]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export async function sealJson(key: CryptoKey, value: unknown, aad: string): Promise<string> {
  let body: Uint8Array = te.encode(JSON.stringify(value));
  let flags = 0;
  if (canGzip() && body.length > 256) {
    body = await pipe(body, new CompressionStream('gzip'));
    flags = 1;
  }
  const iv = random(12);
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, key, buf(body)));
  const out = new Uint8Array(2 + 12 + ct.length);
  out[0] = 1;
  out[1] = flags;
  out.set(iv, 2);
  out.set(ct, 14);
  return toB64(out);
}

export async function openJson<T>(key: CryptoKey, sealed: string, aad: string): Promise<T> {
  const bytes = fromB64(sealed);
  if (bytes[0] !== 1) throw new Error('Formato de datos desconocido.');
  let body: Uint8Array;
  try {
    body = new Uint8Array(await subtle().decrypt({ name: 'AES-GCM', iv: bytes.subarray(2, 14), additionalData: te.encode(aad) }, key, bytes.subarray(14)));
  } catch {
    throw new WrongKeyError();
  }
  if (bytes[1]! & 1) body = await pipe(body, new DecompressionStream('gzip'));
  return JSON.parse(td.decode(body)) as T;
}
