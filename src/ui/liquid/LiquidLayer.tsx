import { lazy, Suspense, useEffect, useRef, useState, type RefObject } from 'react';
import { useTheme } from '@/app/theme';
import { attachMorph } from './morph';
import { useLiquidMode, useReducedMotionPref, type LiquidMode } from './support';
import './liquid.css';

/**
 * Liquid glass behind a surface, with liquid-glass-react: its glass, its rim
 * of light and, where the browser can draw it, what is behind bent and
 * magnified towards the edges like through a drop of water (see support.ts).
 * The surface also morphs: it leans and stretches towards the finger or the
 * pointer and springs back (morph.ts).
 *
 * Put it as the first child of a positioned surface (a bar, a round button…).
 * It sizes itself to that surface and stays behind its content, which it never
 * re-renders. While it is showing, the surface carries data-liquid="on": its
 * own blur, fill and borders step aside so only the library's rim remains.
 */

export type LiquidPreset = 'bar' | 'lens' | 'bubble' | 'panel' | 'toast';

interface Look {
  /** How far the edges bend what is behind (px). */
  displacementScale: number;
  saturation: number;
  aberrationIntensity: number;
  /** Morph strength (0 = still). */
  morph: number;
}

// Frost and tint per preset live in liquid.css.
const PRESETS: Record<LiquidPreset, Look> = {
  bar: { displacementScale: 100, saturation: 175, aberrationIntensity: 1, morph: 0.35 },
  lens: { displacementScale: 70, saturation: 160, aberrationIntensity: 0.5, morph: 0 },
  bubble: { displacementScale: 46, saturation: 170, aberrationIntensity: 1, morph: 1 },
  panel: { displacementScale: 90, saturation: 170, aberrationIntensity: 0.8, morph: 0 },
  toast: { displacementScale: 96, saturation: 175, aberrationIntensity: 1, morph: 0 },
};

const STILL = { x: 0, y: 0 };

// The library loads with the first glass, not at start-up.
const LiquidGlass = lazy(() => import('liquid-glass-react'));

interface Size {
  w: number;
  h: number;
}

export function LiquidLayer({ preset = 'bar', radius = 'pill' }: { preset?: LiquidPreset; radius?: number | 'pill' }) {
  const mode = useLiquidMode();
  const reduce = useReducedMotionPref();
  const ref = useRef<HTMLSpanElement>(null);
  const host = useRef<HTMLElement | null>(null);
  const [size, setSize] = useState<Size | null>(null);
  const look = PRESETS[preset];
  const on = mode !== 'off';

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

  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!on || reduce || !el || look.morph <= 0) return;
    return attachMorph(el, look.morph);
  }, [on, reduce, look.morph]);

  return (
    <span ref={ref} className="lq-layer" data-preset={preset} data-bend={mode === 'bend' ? undefined : 'off'} aria-hidden="true">
      {on && size && (
        <Suspense fallback={null}>
          <Glass key={`${size.w}x${size.h}`} size={size} look={look} mode={mode} radius={radius === 'pill' ? Math.min(size.w, size.h) / 2 : radius} host={host} />
        </Suspense>
      )}
    </span>
  );
}

function Glass({ size, look, mode, radius, host }: { size: Size; look: Look; mode: LiquidMode; radius: number; host: RefObject<HTMLElement | null> }) {
  const { theme } = useTheme();
  const [ready, setReady] = useState(false);

  // The library measures itself (and computes its lens) after mounting; show
  // the glass, and let the surface drop its CSS glass, once it has.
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
        // "shader": a lens computed for this exact size, the closest to a real drop. Where nothing can be bent, the cheap built-in map.
        mode={mode === 'bend' ? 'shader' : 'standard'}
        displacementScale={look.displacementScale}
        saturation={look.saturation}
        aberrationIntensity={look.aberrationIntensity}
        elasticity={0}
        cornerRadius={radius}
        padding="0"
        overLight={theme === 'light'}
        globalMousePos={STILL}
        mouseOffset={STILL}
        style={{ position: 'absolute', top: '50%', left: '50%' }}
      >
        <span className="lq-layer__tint" style={{ width: size.w, height: size.h, borderRadius: radius }} />
      </LiquidGlass>
    </span>
  );
}
