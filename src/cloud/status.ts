import { useSyncExternalStore } from 'react';

/** What the account and the sync are doing, for the screens (no sync code is loaded to read it). */

export type CloudState =
  /** No account on this device. */
  | 'off'
  | 'starting'
  /** Up to date (or about to be). */
  | 'idle'
  | 'syncing'
  /** No connection: changes wait on the device. */
  | 'offline'
  | 'error'
  /** The session ended (signed out elsewhere, password changed, 180 days unused): sign in again. */
  | 'expired'
  /** The data key is not on this device (temporary storage after a reload): sign in again. */
  | 'locked'
  /** Signed in on a device that already had data: the person picks how to combine it. */
  | 'choice';

export interface CloudStatus {
  state: CloudState;
  email?: string;
  createdAt?: number;
  /** When the last full round finished. */
  lastSync?: number;
  /** Changes made here that the server has not confirmed yet. */
  pending: number;
  error?: string;
  /** A sign-in sheet is on screen: dialogs that would cover it wait. */
  authOpen?: boolean;
}

let status: CloudStatus = { state: 'off', pending: 0 };
const listeners = new Set<() => void>();

export function getCloudStatus(): CloudStatus {
  return status;
}

export function setCloudStatus(patch: Partial<CloudStatus>, replace = false): void {
  const next = replace ? ({ pending: 0, authOpen: status.authOpen, ...patch } as CloudStatus) : { ...status, ...patch };
  if (!replace && Object.keys(patch).every((k) => (status as unknown as Record<string, unknown>)[k] === (patch as Record<string, unknown>)[k])) return;
  status = next;
  for (const l of listeners) l();
}

export function subscribeCloud(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useCloudStatus(): CloudStatus {
  return useSyncExternalStore(subscribeCloud, getCloudStatus, getCloudStatus);
}

/** The standalone file opened from disk has no server behind it. */
export const cloudSupported = () => import.meta.env.MODE !== 'standalone';

/** A fast hint, readable before any database opens, that this device has an account (so the sync code loads at start-up). */
const HINT_KEY = 'rumbo.cloud';
export function setCloudHint(on: boolean): void {
  try {
    if (on) localStorage.setItem(HINT_KEY, '1');
    else localStorage.removeItem(HINT_KEY);
  } catch {
    /* private mode: the account is still read from the database */
  }
}
export function hasCloudHint(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return false;
  }
}
