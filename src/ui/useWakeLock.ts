import { useEffect } from 'react';

/**
 * Keeps the screen on while `active` (a session in progress), where the
 * browser allows it (Screen Wake Lock API). The browser drops the lock when
 * the page is hidden, so it is taken again on return. Without support, or
 * when the system refuses (battery saver), the screen simply follows the
 * system settings.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    const wl = (navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinel> } }).wakeLock;
    if (!active || !wl) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const acquire = async () => {
      if (done || lock || document.visibilityState !== 'visible') return;
      try {
        const l = await wl.request('screen');
        if (done) return void l.release();
        lock = l;
        l.addEventListener('release', () => {
          if (lock === l) lock = null;
        });
      } catch {
        /* refused: nothing to do */
      }
    };
    void acquire();
    const onVisible = () => void acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release();
      lock = null;
    };
  }, [active]);
}
