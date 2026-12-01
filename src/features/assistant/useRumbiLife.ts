import { useEffect, useRef, useState, type RefObject } from 'react';
import type { MascotHandle } from '../mascot/Mascot';
import { ACTIVITY_STATE, BUSY_MS, DURATION, pickActivity, restMs, type LifeActivity, type LifeMood } from '../mascot/life';

/** What Rumbi is doing: one of his pastimes, or recharging when the streak lights up. */
export type LifeMoment = LifeActivity | 'charge';

export const CHARGE_MS = 3200;

interface Options {
  /** He may play now (not hidden, dragged, covered by a dialog, or with reduced motion). */
  enabled: boolean;
  mood: LifeMood;
  /** Today's streak, to recharge the moment it lights up. */
  todayActive: boolean | undefined;
  mascot: RefObject<MascotHandle | null>;
  /** About to start something: come out of the edge for this long. */
  onShow: (ms: number) => void;
  /** Low-power devices: rest longer between pastimes. */
  slow?: boolean;
}

type Setters = { moment: (m: LifeMoment | null) => void; state: (s: string | null) => void };

/**
 * The timers behind one Rumbi: plays a moment (its gaze, gestures and state
 * changes over time), stops it, and remembers what he did last.
 */
function createLife(set: Setters, mascot: RefObject<MascotHandle | null>) {
  let timers: number[] = [];
  let last: LifeActivity | undefined;
  let busyAt = 0;
  const later = (ms: number, f: () => void) => {
    timers.push(window.setTimeout(f, ms));
  };
  const halt = () => {
    timers.forEach((t) => window.clearTimeout(t));
    timers = [];
    mascot.current?.lookAway();
  };
  return {
    get playing() {
      return timers.length > 0;
    },
    get free() {
      return Date.now() - busyAt > BUSY_MS && document.visibilityState === 'visible';
    },
    get last() {
      return last;
    },
    markBusy() {
      busyAt = Date.now();
    },
    /** Cancels the timers only (for when React state is reset elsewhere). */
    halt,
    stop() {
      halt();
      set.moment(null);
      set.state(null);
    },
    play(m: LifeMoment, onShow: (ms: number) => void) {
      halt();
      const ms = m === 'charge' ? CHARGE_MS : DURATION[m];
      onShow(ms + 1200);
      set.moment(m);
      set.state(m === 'charge' ? 'celebrate' : ACTIVITY_STATE[m]);
      const r = () => mascot.current;
      if (m === 'look') {
        later(250, () => r()?.lookAt(-0.9, -0.05));
        later(1050, () => r()?.lookAt(0.9, -0.1));
        later(1850, () => r()?.lookAt(-0.35, -0.7));
        later(2500, () => r()?.lookAway());
      } else if (m === 'jump') {
        [0, 440, 880, 1320].forEach((t) => later(t, () => r()?.poke('bounce')));
      } else if (m === 'hum') {
        later(300, () => r()?.lookAt(0.3, -0.4));
      } else if (m === 'low') {
        later(200, () => r()?.lookAt(0, 0.6));
        later(2400, () => set.state('drowsy'));
      } else if (m === 'run') {
        later(1300, () => r()?.poke('bounce'));
      } else if (m === 'charge') {
        later(1400, () => set.state('excited'));
        [1500, 1900, 2300].forEach((t) => later(t, () => r()?.poke('bounce')));
      }
      later(ms, () => {
        timers = [];
        set.moment(null);
        set.state(null);
        r()?.lookAway();
        if (m !== 'charge') last = m;
      });
    },
  };
}

/**
 * Rumbi's life on the floating button: after a calm stretch, if nobody is
 * touching, scrolling or typing, he does one of his things, then rests again.
 * Any touch, scroll or key stops him at once. Returns what he is doing and
 * the engine state to play meanwhile.
 */
export function useRumbiLife({ enabled, mood, todayActive, mascot, onShow, slow = false }: Options) {
  const [moment, setMoment] = useState<LifeMoment | null>(null);
  const [state, setState] = useState<string | null>(null);
  const [life] = useState(() => createLife({ moment: setMoment, state: setState }, mascot));
  const latest = useRef({ mood, onShow });
  useEffect(() => {
    latest.current = { mood, onShow };
  });

  // Hidden, dragged or covered: whatever he was doing ends (state reset while rendering, timers below).
  const [wasEnabled, setWasEnabled] = useState(enabled);
  if (enabled !== wasEnabled) {
    setWasEnabled(enabled);
    if (!enabled) {
      setMoment(null);
      setState(null);
    }
  }

  // The person is using the app: he waits, and stops what he was doing.
  useEffect(() => {
    const busy = () => {
      life.markBusy();
      if (life.playing) life.stop();
    };
    window.addEventListener('pointerdown', busy, { passive: true });
    window.addEventListener('keydown', busy);
    window.addEventListener('scroll', busy, { passive: true });
    window.addEventListener('wheel', busy, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', busy);
      window.removeEventListener('keydown', busy);
      window.removeEventListener('scroll', busy);
      window.removeEventListener('wheel', busy);
    };
  }, [life]);

  // The schedule: rest, then a pastime if the coast is clear.
  useEffect(() => {
    if (!enabled) {
      life.halt();
      return;
    }
    let timer = 0;
    const next = (ms: number) => {
      timer = window.setTimeout(tick, ms);
    };
    const tick = () => {
      if (!life.free || life.playing) return next(4000);
      const a = pickActivity(latest.current.mood, Math.random, life.last);
      life.play(a, latest.current.onShow);
      next(DURATION[a] + restMs() * (slow ? 2 : 1));
    };
    next(restMs(Math.random, true) * (slow ? 1.5 : 1));
    return () => window.clearTimeout(timer);
  }, [enabled, life, slow]);

  // Today's streak lights up while he is on screen: he recharges and celebrates.
  const wasActive = useRef(todayActive);
  useEffect(() => {
    const before = wasActive.current;
    wasActive.current = todayActive;
    if (before === false && todayActive === true && enabled) {
      const t = window.setTimeout(() => life.play('charge', latest.current.onShow), 900);
      return () => window.clearTimeout(t);
    }
  }, [todayActive, enabled, life]);

  useEffect(() => () => life.halt(), [life]);

  // Development only: play a moment by hand (window.__rumbi('ball')) to see it without waiting.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const w = window as Window & { __rumbi?: (m: LifeMoment) => void };
    w.__rumbi = (m) => life.play(m, latest.current.onShow);
    return () => {
      delete w.__rumbi;
    };
  }, [life]);

  return { moment, state };
}
