/**
 * The contract between the app and the cloud functions (shared by both).
 *
 * The server never sees a password, a recovery code or any of the person's
 * data: it receives keys derived on the device (`auth`, `rc`) that only prove
 * who is asking, the data key wrapped (encrypted) by keys that never leave the
 * device, and change batches already encrypted with that data key.
 */

/** Key derivation on the device: PBKDF2-SHA256 over the password, salted with the account. */
export const KDF_ITERATIONS = 600_000;

export const LIMITS = {
  /** One encrypted change batch. */
  pushChars: 1_500_000,
  /** One encrypted snapshot of everything. */
  snapshotChars: 4_500_000,
  /** What one pull returns at most (it says `more` when there is more). */
  pullChars: 4_000_000,
  /** Batches after the last snapshot before the server asks a device to compact. */
  compactAfter: 40,
  /** Batches after the last snapshot the server keeps before it insists on a compaction. */
  maxPending: 400,
} as const;

/** base64 of 32 bytes (a derived proof). */
const PROOF = /^[A-Za-z0-9+/]{43}=$/;
/** base64 of a wrapped key: 12-byte IV + 32-byte key + 16-byte tag. */
const WRAPPED = /^[A-Za-z0-9+/]{80}$/;
/** SHA-256 in hex: the account id derived from the email. */
const ACCOUNT_ID = /^[0-9a-f]{64}$/;
const B64 = /^[A-Za-z0-9+/]*={0,2}$/;

export const isProof = (v: unknown): v is string => typeof v === 'string' && PROOF.test(v);
export const isWrapped = (v: unknown): v is string => typeof v === 'string' && WRAPPED.test(v);
export const isAccountId = (v: unknown): v is string => typeof v === 'string' && ACCOUNT_ID.test(v);
export const isCipher = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.length > 0 && v.length <= max && v.length % 4 === 0 && B64.test(v);

export interface WrappedKeys {
  /** The data key wrapped with the password key. */
  pw: string;
  /** The data key wrapped with the recovery-code key. */
  rc: string;
}

// ── Auth ───────────────────────────────────────────────────────────────

export interface RegisterBody {
  id: string;
  auth: string;
  rc: string;
  keys: WrappedKeys;
  iter: number;
}

export interface LoginBody {
  id: string;
  auth: string;
}

export interface SessionInfo {
  uid: string;
  createdAt: number;
  /** PBKDF2 iterations the account uses. */
  iter: number;
}

export interface LoginResult extends SessionInfo {
  /** The data key wrapped with the password key. */
  pw: string;
}

export interface RecoverStartBody {
  id: string;
  rc: string;
}

export interface RecoverStartResult {
  /** The data key wrapped with the recovery-code key. */
  rcKey: string;
  iter: number;
}

export interface RecoverFinishBody {
  id: string;
  rc: string;
  auth: string;
  newRc: string;
  keys: WrappedKeys;
}

export interface PasswordBody {
  auth: string;
  newAuth: string;
  pw: string;
}

export interface RecoveryCodeBody {
  auth: string;
  newRc: string;
  rcKey: string;
}

export interface ProofBody {
  auth: string;
}

// ── Sync ───────────────────────────────────────────────────────────────

export interface CipherAt {
  seq: number;
  data: string;
}

export interface PullResult {
  /** The last sequence number this answer covers. */
  seq: number;
  /** Server clock (ms), to correct the device clock for last-writer-wins. */
  now: number;
  /** Everything up to `snapshot.seq`, when the device is behind the last compaction. */
  snapshot?: CipherAt;
  batches: CipherAt[];
  /** More batches are waiting: pull again from `seq`. */
  more: boolean;
  /** The log is long: a device that is up to date should upload a snapshot. */
  compact: boolean;
  /** The device is ahead of the server (the account was reset): start over. */
  reset?: boolean;
}

export interface PushResult {
  seq: number;
  now: number;
}

export interface ApiError {
  ok: false;
  error: { code: string; message: string };
}
