import { lazy, Suspense, useEffect, useRef, useState, type RefObject } from 'react';
import { useTheme } from '@/app/theme';
import { useFinePointer, useReducedMotionPref, useRefraction } from './support';
import './liquid.css';

/**
 * Real liquid glass behind a surface, with liquid-glass-react: what is behind
 * the surface is seen through it bent and magnified towards the edges, like
 * through a drop of water, with a soft rim of light; with a mouse the glass
 * also leans towards the pointer.
 *
 * Put it as the first child of a positioned surface (a bar, a round button…).
 * It sizes itself to that surface and stays behind its content, which it never
 * re-renders. Where the refraction can't be drawn (see support.ts) it renders
 * nothing, the library isn't even downloaded, and the surface keeps its CSS
 * glass. While it is showing, the surface carries data-liquid="on" so its own
 * blur and fill step aside.
 */

export type LiquidPreset = 'bar' | 'lens' | 'bubble' | 'panel' | 'toast';

interface Look {
  /** How far the edges bend what is behind (px). */
  displacementScale: number;
  saturation: number;
  aberrationIntensity: number;
  /** Lean towards the pointer (mouse only). */
  elasticity: number;
}

// "shader" displacement: a lens computed for the surface's exact size, the
// closest to a real drop. Frost and tint per preset live in liquid.css.
const PRESETS: Record<LiquidPreset, Look> = {
  bar: { displacementScale: 130, saturation: 175, aberrationIntensity: 1, elasticity: 0.05 },
  lens: { displacementScale: 70, saturation: 160, aberrationIntensity: 0.5, elasticity: 0 },
  bubble: { displacementScale: 46, saturation: 170, aberrationIntensity: 1, elasticity: 0.28 },
  panel: { displacementScale: 90, saturation: 170, aberrationIntensity: 0.8, elasticity: 0 },
  toast: { displacementScale: 96, saturation: 175, aberrationIntensity: 1, elasticity: 0 },
};

const STILL = { x: 0, y: 0 };

// Downloaded only where the refraction can be drawn (see support.ts).
const LiquidGlass = lazy(() => import('liquid-glass-react'));

interface Size {
  w: number;
  h: number;
}

export function LiquidLayer({ preset = 'bar', radius = 'pill' }: { preset?: LiquidPreset; radius?: number | 'pill' }) {
  const on = useRefraction();
  const ref = useRef<HTMLSpanElement>(null);
  const host = useRef<HTMLElement | null>(null);
  const [size, setSize] = useState<Size | null>(null);

  // The surface's layout size (not its on-screen box), so a pressed, scaled or dragged surface keeps its glass.
  useEffect(() => {
    const el = ref.current;
    if (!on || !el) return;
    host.current = el.parentElement;
    const ro = new ResizeObserver(() => {
      const w = Math.round(el.offsetWidth);
      const h = Math.round(el.offsetHeight);
      setSize((s) => (s && s.w === w && s.h === h ? s : w > 0 && h > 0 ? { w, h } : null));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [on]);

  return (
    <span ref={ref} className="lq-layer" data-preset={preset} aria-hidden="true">
      {on && size && (
        <Suspense fallback={null}>
          <Glass key={`${size.w}x${size.h}`} size={size} look={PRESETS[preset]} radius={radius === 'pill' ? Math.min(size.w, size.h) / 2 : radius} host={host} />
        </Suspense>
      )}
    </span>
  );
}

function Glass({ size, look, radius, host }: { size: Size; look: Look; radius: number; host: RefObject<HTMLElement | null> }) {
  const { theme } = useTheme();
  const fine = useFinePointer();
  const reduce = useReducedMotionPref();
  const [ready, setReady] = useState(false);
  const elastic = fine && !reduce && look.elasticity > 0;

  // The library measures itself and computes its lens for that size after
  // mounting; show the glass (and let the surface drop its CSS blur) once it
  // has, so it never flashes at a wrong size.
  useEffect(() => {
    const t = window.setTimeout(() => setReady(true), 90);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    const el = host.current;
    if (!ready || !el) return;
    el.setAttribute('data-liquid', 'on');
    return () => el.removeAttribute('data-liquid');
  }, [ready, host]);

  return (
    <span className="lq-glass" data-ready={ready || undefined}>
      <LiquidGlass
        mode="shader"
        displacementScale={look.displacementScale}
        saturation={look.saturation}
        aberrationIntensity={look.aberrationIntensity}
        elasticity={elastic ? look.elasticity : 0}
        cornerRadius={radius}
        padding="0"
        overLight={theme === 'light'}
        mouseContainer={elastic ? host : null}
        globalMousePos={elastic ? undefined : STILL}
        mouseOffset={elastic ? undefined : STILL}
        style={{ position: 'absolute', top: '50%', left: '50%' }}
      >
        <span className="lq-layer__tint" style={{ width: size.w, height: size.h, borderRadius: radius }} />
      </LiquidGlass>
    </span>
  );
}
