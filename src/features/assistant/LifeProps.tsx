import { useEffect, useRef, type RefObject } from 'react';
import type { MascotHandle } from '../mascot/Mascot';
import { ballAt, BALL_BOUNCE_MS, BALL_BOUNCES } from '../mascot/life';
import type { LifeMoment } from './useRumbiLife';

/** The props of his pastimes, drawn over the floating button (decorative). */
export function LifeProps({ moment, dir, mascot }: { moment: LifeMoment | null; dir: 1 | -1; mascot: RefObject<MascotHandle | null> }) {
  if (!moment) return null;
  return (
    <span className="rumbi-life" data-moment={moment} data-dir={dir === 1 ? 'right' : 'left'} aria-hidden="true">
      {moment === 'ball' && <Ball dir={dir} mascot={mascot} />}
      {moment === 'nap' && (
        <span className="rumbi-life__zzz">
          <i>z</i>
          <i>z</i>
          <i>Z</i>
        </span>
      )}
      {moment === 'hum' && (
        <span className="rumbi-life__notes">
          <i>♪</i>
          <i>♫</i>
          <i>♪</i>
        </span>
      )}
      {(moment === 'low' || moment === 'charge') && (
        <span className="rumbi-life__battery" data-charging={moment === 'charge' || undefined}>
          <i />
          <i />
          <i />
          <i />
        </span>
      )}
    </span>
  );
}

/**
 * A green tennis ball he keeps up: it bounces on his inner side, he follows
 * it with his eyes and strikes it every time it comes down, then lets it roll
 * away. Moved frame by frame on the element itself (no React render).
 */
function Ball({ dir, mascot }: { dir: 1 | -1; mascot: RefObject<MascotHandle | null> }) {
  const ball = useRef<HTMLSpanElement>(null);
  const shadow = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    const start = performance.now();
    let beat = -1;
    const frame = (now: number) => {
      const t = now - start;
      const p = ballAt(t, dir);
      const b = ball.current;
      const s = shadow.current;
      if (b) {
        b.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) rotate(${((t / 4) * dir).toFixed(0)}deg) scale(${p.scale})`;
        b.style.opacity = p.opacity.toFixed(2);
      }
      if (s) {
        const lift = Math.max(0, 22 - p.y) / 56; // 0 on the ground → 1 at the top
        s.style.transform = `translate(${p.x.toFixed(1)}px, 30px) scale(${(1 - lift * 0.55).toFixed(2)})`;
        s.style.opacity = (p.opacity * (0.5 - lift * 0.3)).toFixed(2);
      }
      // Half-beats: a strike as it comes down, a glance up as it flies.
      const half = Math.floor(t / (BALL_BOUNCE_MS / 2));
      if (half !== beat && t < BALL_BOUNCES * BALL_BOUNCE_MS) {
        beat = half;
        if (half % 2 === 0) {
          mascot.current?.poke('bounce');
          mascot.current?.lookAt(dir * 0.8, 0.35);
        } else mascot.current?.lookAt(dir * 0.7, -0.7);
      }
      if (t < BALL_BOUNCES * BALL_BOUNCE_MS + 950) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [dir, mascot]);
  return (
    <>
      <span ref={shadow} className="rumbi-life__shadow" />
      <span ref={ball} className="rumbi-life__ball">
        <svg viewBox="0 0 20 20" width="15" height="15">
          <defs>
            <radialGradient id="rumbi-ball" cx="35%" cy="30%" r="75%">
              <stop offset="0" stopColor="#efff8a" />
              <stop offset="0.55" stopColor="#c7ea2d" />
              <stop offset="1" stopColor="#8fb514" />
            </radialGradient>
          </defs>
          <circle cx="10" cy="10" r="9.5" fill="url(#rumbi-ball)" />
          <path d="M2.2 6.2c3.4 1.6 3.8 6 .9 8.3M17.8 5.5c-3.4 1.7-3.9 6.1-.9 8.6" fill="none" stroke="#fbfff0" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </span>
    </>
  );
}
