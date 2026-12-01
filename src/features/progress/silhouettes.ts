import type { PhotoPose } from '@/domain/photos';
import type { BodyFigure } from '@/domain/types';

/**
 * Outlines to stand in for each progress photo, with real human proportions
 * (the eight-head canon: shoulders two heads wide, the crotch at half the
 * height, the knees at a quarter from the ground, the fingertips at mid-thigh).
 * Each outline goes through anatomical landmarks, in head units, and is
 * smoothed into curves (Catmull–Rom), so it reads as a body, not a shape.
 *
 * Front and back share the outline (arms a little away from the body, as the
 * photos ask); the profile faces right; `side` (the left side towards the
 * camera) faces the camera's left, so it is mirrored. Male, female and neutral
 * follow the figure chosen for the muscle map.
 */

/** The box the outlines are drawn in (same as the muscle map's). */
export const SIL_BOX = { w: 200, h: 440 } as const;
/** Top of the head and soles of the feet in the box, for the guide lines. */
export const SIL_HEAD = 11;
export const SIL_FEET = 430;

const UNIT = (SIL_FEET - SIL_HEAD) / 8;
const CX = SIL_BOX.w / 2;

type P = [number, number];

/** A closed (or open) smooth path through the points, as cubic Béziers. */
function smooth(pts: readonly P[], closed: boolean, tension = 0.5): string {
  const n = pts.length;
  const at = (i: number) => pts[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]!;
  const f = (v: number) => (Math.round(v * 10) / 10).toString();
  let d = `M ${f(pts[0]![0])} ${f(pts[0]![1])}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const k = tension / 3;
    const c1: P = [p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k];
    const c2: P = [p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k];
    d += ` C ${f(c1[0])} ${f(c1[1])} ${f(c2[0])} ${f(c2[1])} ${f(p2[0])} ${f(p2[1])}`;
  }
  return closed ? `${d} Z` : d;
}

/** Head units (x from the body's axis, y down from the top of the head) to the box. */
const toBox = ([x, y]: P): P => [CX + x * UNIT, SIL_HEAD + y * UNIT];

// ── Front (and back): one half, from the top of the head to the crotch ──

/** Half-widths at each landmark; the other half is its mirror. */
const FRONT: Record<BodyFigure, P[]> = {
  male: [
    [0, 0],
    [0.2, 0.05],
    [0.31, 0.22],
    [0.34, 0.47],
    [0.31, 0.72],
    [0.24, 0.92],
    [0.22, 1.04], // jaw into the neck
    [0.24, 1.2],
    [0.42, 1.33], // trapezius
    [0.76, 1.43],
    [0.98, 1.56], // top of the shoulder
    [1.1, 1.86], // deltoid
    [1.14, 2.36],
    [1.2, 2.94], // elbow
    [1.29, 3.44],
    [1.35, 4.02], // wrist
    [1.41, 4.42],
    [1.35, 4.8], // fingertips
    [1.24, 4.86],
    [1.17, 4.54],
    [1.14, 4.06],
    [1.06, 3.52],
    [0.96, 2.98],
    [0.86, 2.46],
    [0.76, 2.05], // armpit
    [0.73, 2.32],
    [0.62, 2.95], // waist
    [0.64, 3.36],
    [0.76, 3.92], // hip
    [0.74, 4.42],
    [0.66, 5.2],
    [0.56, 5.96], // knee
    [0.6, 6.48], // calf
    [0.5, 7.2],
    [0.38, 7.72], // ankle
    [0.47, 7.94],
    [0.42, 8.0],
    [0.2, 8.0],
    [0.2, 7.72],
    [0.11, 6.55],
    [0.13, 6.0],
    [0.1, 5.0],
    [0.05, 4.2],
    [0, 4.06], // crotch
  ],
  female: [
    [0, 0],
    [0.2, 0.05],
    [0.31, 0.22],
    [0.33, 0.47],
    [0.3, 0.72],
    [0.22, 0.93],
    [0.2, 1.05],
    [0.21, 1.22],
    [0.38, 1.35],
    [0.66, 1.46],
    [0.86, 1.6],
    [0.96, 1.9],
    [0.99, 2.38],
    [1.06, 2.94],
    [1.16, 3.44],
    [1.23, 4.0],
    [1.28, 4.4],
    [1.22, 4.74],
    [1.12, 4.8],
    [1.06, 4.5],
    [1.03, 4.04],
    [0.95, 3.5],
    [0.84, 2.96],
    [0.75, 2.46],
    [0.67, 2.08], // armpit
    [0.66, 2.34], // side of the bust
    [0.55, 2.88], // waist
    [0.66, 3.34],
    [0.84, 3.96], // hip
    [0.82, 4.46],
    [0.7, 5.22],
    [0.55, 5.98],
    [0.57, 6.5],
    [0.47, 7.2],
    [0.35, 7.72],
    [0.43, 7.93],
    [0.39, 8.0],
    [0.19, 8.0],
    [0.19, 7.72],
    [0.1, 6.55],
    [0.12, 6.0],
    [0.09, 5.0],
    [0.04, 4.22],
    [0, 4.08],
  ],
  neutral: [],
};
// Neutral: halfway between the two.
FRONT.neutral = FRONT.male.map(([x, y], i) => [(x + FRONT.female[i]![0]) / 2, (y + FRONT.female[i]![1]) / 2]);

function frontPath(figure: BodyFigure): string {
  const half = FRONT[figure];
  const left = half.map(([x, y]): P => [-x, y]);
  const right = half.slice(1, -1).reverse();
  return smooth([...left, ...right].map(toBox), true);
}

// ── Profile, facing right: the front of the body, then the back ─────────

const PROFILE: Record<'male' | 'female', P[]> = {
  male: [
    [0.02, 0], // top of the head
    [0.26, 0.07],
    [0.38, 0.25], // forehead
    [0.43, 0.43], // brow
    [0.41, 0.5],
    [0.52, 0.6], // nose
    [0.44, 0.67],
    [0.46, 0.75], // lips
    [0.42, 0.84],
    [0.41, 0.93], // chin
    [0.24, 1.0],
    [0.18, 1.18], // neck
    [0.3, 1.47],
    [0.45, 1.86], // chest
    [0.44, 2.18],
    [0.38, 2.6],
    [0.39, 3.05],
    [0.41, 3.38], // lower belly
    [0.33, 3.86],
    [0.42, 4.36], // front of the thigh
    [0.37, 5.3],
    [0.27, 5.98], // knee
    [0.28, 6.4],
    [0.2, 7.25],
    [0.15, 7.7], // ankle
    [0.34, 7.86],
    [0.62, 7.95],
    [0.74, 7.98], // toes
    [0.7, 8.0],
    [-0.19, 8.0],
    [-0.25, 7.86], // heel
    [-0.16, 7.5],
    [-0.21, 7.0],
    [-0.34, 6.55], // calf
    [-0.21, 6.0], // back of the knee
    [-0.27, 5.4],
    [-0.31, 4.7],
    [-0.4, 4.2],
    [-0.49, 3.86], // glutes
    [-0.36, 3.38],
    [-0.3, 3.05], // small of the back
    [-0.36, 2.5],
    [-0.45, 1.92], // upper back
    [-0.36, 1.5],
    [-0.2, 1.22],
    [-0.23, 1.02], // nape
    [-0.4, 0.84],
    [-0.47, 0.55],
    [-0.4, 0.22],
    [-0.22, 0.05],
  ],
  female: [
    [0.02, 0],
    [0.25, 0.07],
    [0.36, 0.25],
    [0.41, 0.43],
    [0.39, 0.5],
    [0.49, 0.6],
    [0.42, 0.67],
    [0.44, 0.75],
    [0.4, 0.84],
    [0.38, 0.93],
    [0.22, 1.01],
    [0.16, 1.2],
    [0.27, 1.52],
    [0.5, 1.98], // bust
    [0.44, 2.3],
    [0.33, 2.7],
    [0.36, 3.1],
    [0.39, 3.42],
    [0.33, 3.9],
    [0.41, 4.38],
    [0.36, 5.3],
    [0.26, 5.98],
    [0.27, 6.4],
    [0.19, 7.25],
    [0.14, 7.7],
    [0.32, 7.86],
    [0.58, 7.95],
    [0.69, 7.98],
    [0.65, 8.0],
    [-0.18, 8.0],
    [-0.24, 7.86],
    [-0.15, 7.5],
    [-0.2, 7.0],
    [-0.33, 6.55],
    [-0.2, 6.0],
    [-0.27, 5.4],
    [-0.33, 4.7],
    [-0.45, 4.2],
    [-0.56, 3.88], // glutes
    [-0.4, 3.38],
    [-0.31, 3.02],
    [-0.33, 2.5],
    [-0.4, 1.94],
    [-0.32, 1.5],
    [-0.18, 1.24],
    [-0.21, 1.03],
    [-0.38, 0.84],
    [-0.45, 0.55],
    [-0.39, 0.22],
    [-0.21, 0.05],
  ],
};

/** The arm hanging along the side, drawn inside the profile. */
const ARM: P[] = [
  [-0.12, 1.52],
  [0.13, 1.6],
  [0.21, 2.1],
  [0.17, 2.62],
  [0.12, 3.02], // elbow
  [0.17, 3.55],
  [0.19, 4.05], // wrist
  [0.2, 4.42],
  [0.12, 4.78], // fingertips
  [0.01, 4.74],
  [-0.03, 4.38],
  [-0.05, 4.02],
  [-0.08, 3.55],
  [-0.14, 3.02],
  [-0.2, 2.55],
  [-0.22, 2.0],
];

function profilePath(figure: BodyFigure): string {
  const pts =
    figure === 'neutral' ? PROFILE.male.map(([x, y], i): P => [(x + PROFILE.female[i]![0]) / 2, (y + PROFILE.female[i]![1]) / 2]) : PROFILE[figure];
  return smooth(pts.map(toBox), true);
}

export interface Silhouette {
  d: string;
  /** A line drawn inside (the arm in a profile). */
  inner?: string;
  /** Flip horizontally around the box's centre. */
  mirror: boolean;
}

const cache = new Map<string, Silhouette>();

export function silhouetteFor(pose: PhotoPose, figure: BodyFigure): Silhouette {
  const key = `${pose}:${figure}`;
  let s = cache.get(key);
  if (!s) {
    s =
      pose === 'front' || pose === 'back'
        ? { d: frontPath(figure), mirror: false }
        : { d: profilePath(figure), inner: smooth(ARM.map(toBox), true), mirror: pose === 'side' };
    cache.set(key, s);
  }
  return s;
}
