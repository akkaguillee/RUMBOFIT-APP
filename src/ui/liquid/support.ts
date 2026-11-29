import { useSyncExternalStore } from 'react';

/**
 * How liquid-glass-react can draw here.
 *
 *   bend  Chromium-based browsers (Chrome, Edge, Samsung Internet, Opera, on
 *         Android and desktop): the full effect, what is behind is bent like
 *         through a drop of water.
 *   flat  Safari, every browser on iPhone and iPad (they all use Safari's
 *         engine) and Firefox: they can't bend the backdrop (the library says
 *         so too), so the same glass is frosted instead, with its rim and morph.
 *   off   «Efectos ligeros» (or a low-power device) and «Reducir
 *         transparencia»: RUMBO's plain CSS glass.
 */
export type LiquidMode = 'bend' | 'flat' | 'off';

type UAData = { brands?: { brand: string }[] };

function chromiumEngine(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  // iOS / iPadOS: Safari's engine whatever the browser (CriOS = Chrome on iPhone).
  if (/\b(iPhone|iPad|iPod)\b|\b(CriOS|FxiOS|EdgiOS)\//.test(ua)) return false;
  if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return false;
  const brands = (navigator as Navigator & { userAgentData?: UAData }).userAgentData?.brands;
  if (brands?.length) return brands.some((b) => b.brand === 'Chromium');
  return /\b(Chrome|Chromium)\/\d+/.test(ua) && !/\bFirefox\//.test(ua);
}

let engine: boolean | null = null;
const lessTransparency = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches === true;

function snapshot(): LiquidMode {
  if (document.documentElement.classList.contains('lite') || lessTransparency()) return 'off';
  engine ??= chromiumEngine();
  return engine ? 'bend' : 'flat';
}

function subscribe(onChange: () => void): () => void {
  const mo = new MutationObserver(onChange);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  const mq = window.matchMedia?.('(prefers-reduced-transparency: reduce)');
  mq?.addEventListener?.('change', onChange);
  return () => {
    mo.disconnect();
    mq?.removeEventListener?.('change', onChange);
  };
}

export function useLiquidMode(): LiquidMode {
  return useSyncExternalStore(subscribe, snapshot, () => 'off');
}

const reduceQuery = '(prefers-reduced-motion: reduce)';
function subscribeReduce(onChange: () => void) {
  const mq = window.matchMedia?.(reduceQuery);
  mq?.addEventListener?.('change', onChange);
  return () => mq?.removeEventListener?.('change', onChange);
}

export const useReducedMotionPref = () => useSyncExternalStore(subscribeReduce, () => window.matchMedia?.(reduceQuery).matches === true, () => false);
