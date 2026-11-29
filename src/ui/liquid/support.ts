import { useSyncExternalStore } from 'react';

/**
 * Whether this browser can show the real liquid-glass refraction
 * (liquid-glass-react bends the backdrop with an SVG displacement filter).
 *
 * Only Chromium-based browsers draw it (Chrome, Edge, Samsung Internet, Opera,
 * on Android and desktop). Safari and every browser on iPhone and iPad (they
 * all use Safari's engine) and Firefox don't: there the surfaces keep RUMBO's
 * CSS glass, which looks the same minus the bending. It is also off with
 * «Efectos ligeros» (or a low-power device) and with «Reducir transparencia».
 */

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

function snapshot(): boolean {
  engine ??= chromiumEngine();
  return engine && !document.documentElement.classList.contains('lite') && !lessTransparency();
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

export function useRefraction(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}

function mediaSubscribe(query: string) {
  return (onChange: () => void) => {
    const mq = window.matchMedia?.(query);
    mq?.addEventListener?.('change', onChange);
    return () => mq?.removeEventListener?.('change', onChange);
  };
}

const finePointerQuery = '(hover: hover) and (pointer: fine)';
const subscribeFine = mediaSubscribe(finePointerQuery);
const subscribeReduce = mediaSubscribe('(prefers-reduced-motion: reduce)');

/** A mouse or trackpad: the glass can lean towards the pointer. */
export const useFinePointer = () => useSyncExternalStore(subscribeFine, () => window.matchMedia?.(finePointerQuery).matches === true, () => false);
export const useReducedMotionPref = () => useSyncExternalStore(subscribeReduce, () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true, () => false);
