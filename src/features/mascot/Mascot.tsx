import { Avatar, type AvatarHandle } from '@bible-strong/avatar-react';
import { useImperativeHandle, useRef, useState, type CSSProperties, type Ref } from 'react';
import { useTheme } from '@/app/theme';
import { cx } from '@/ui/cx';
import { EXPRESSION_STATES, rumbiFor } from './character';
import type { MascotExpression } from './expression';
import { TAP_REACTIONS, type TapReaction } from './rig';
import './mascot.css';

export const MASCOT_NAME = 'Rumbi, tu compañero de RUMBO';

/** Lets a parent that owns the pointer (the floating assistant) play Rumbi's reactions. */
export interface MascotHandle {
  press: () => void;
  cancelPress: () => void;
  tap: () => TapReaction | undefined;
  lookAt: (nx: number, ny: number) => void;
  /** Lets go of the gaze (back to the pointer or the clip's own glances). */
  lookAway: () => void;
  /** A gesture over whatever plays. */
  poke: (gesture: 'bounce' | 'nod' | 'spin') => void;
}

interface Props {
  expression: MascotExpression;
  /** Rendered size in px (moves may overflow it a little). */
  size?: number;
  className?: string;
  /** Tap reactions and a gaze that follows the pointer or finger. Renders a button. */
  interactive?: boolean;
  /** Gaze follows the pointer or finger (defaults to `interactive`). */
  follow?: boolean;
  /** Holds the current pose until unpaused. */
  paused?: boolean;
  /** A state of the engine's catalogue that wins over the expression (e.g. `thinking` while the coach works). */
  state?: string;
  /** Accessible name. */
  label?: string;
  onTap?: (reaction: TapReaction) => void;
  handle?: Ref<MascotHandle>;
}

const GESTURE: Record<TapReaction, 'bounce' | 'nod' | 'spin'> = { hop: 'bounce', squint: 'nod', wink: 'spin' };

/**
 * Rumbi, RUMBO's coach: a round character in the accent colour with a sports
 * headband whose ends fly behind it and a pair of trainers. It is drawn and
 * animated by the avatar engine (@bible-strong/avatar-react, MIT): breathing,
 * blinks, glances, a gaze that can follow the pointer, a set of moods and
 * gestures on taps. The engine stops off screen, and holds a still pose with
 * reduced motion. Small Rumbis (in lists and chat lines) settle after a moment.
 */
export function Mascot({ expression, size = 72, className, interactive = false, follow = interactive, paused = false, state, label = MASCOT_NAME, onTap, handle }: Props) {
  const { accent } = useTheme();
  const avatar = useRef<AvatarHandle>(null);
  const [gaze, setGaze] = useState<[number, number] | null>(null);
  const tapCount = useRef(0);

  const tap = (): TapReaction => {
    const reaction = TAP_REACTIONS[tapCount.current++ % TAP_REACTIONS.length]!;
    avatar.current?.poke(GESTURE[reaction]);
    return reaction;
  };

  useImperativeHandle(
    handle,
    () => ({
      press: () => avatar.current?.poke('nod'),
      cancelPress: () => undefined,
      tap,
      // Ours is y down, the engine's is y up.
      lookAt: (nx, ny) => setGaze([Math.max(-1, Math.min(1, nx)), Math.max(-1, Math.min(1, -ny))]),
      lookAway: () => setGaze(null),
      poke: (gesture) => avatar.current?.poke(gesture),
    }),
    [],
  );

  const svg = (
    <Avatar
      ref={avatar}
      character={rumbiFor(accent)}
      state={state ?? EXPRESSION_STATES[expression]}
      size={size}
      paused={paused}
      lookAt={gaze}
      followPointer={follow}
      settleAfterMs={size < 48 ? 1600 : 0}
      ariaLabel={label}
      className="mascot__svg"
    />
  );

  const style = { '--mascot-size': `${size}px` } as CSSProperties;
  if (!interactive) {
    return (
      <span className={cx('mascot', className)} style={style}>
        {svg}
      </span>
    );
  }
  return (
    <button
      type="button"
      className={cx('mascot mascot--interactive', className)}
      aria-label={label}
      style={style}
      onClick={() => onTap?.(tap())}
    >
      {svg}
    </button>
  );
}

export default Mascot;
