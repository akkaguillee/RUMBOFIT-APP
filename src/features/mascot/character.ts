import type { AvatarCharacter } from '@bible-strong/avatar-core';
import type { Accent } from '@/app/theme';
import type { MascotExpression } from './expression';

/**
 * Rumbi as a character of the avatar engine (@bible-strong/avatar-core, MIT):
 * a round coach in RUMBO's accent colour with a sports headband whose ends
 * fly behind it like speed lines, and a pair of trainers. The drawing is
 * RUMBO's own; the engine gives it volume, its faces and its moves.
 */

type Hex = `#${string}`;

export interface RumbiPalette {
  body: Hex;
  eyes: Hex;
  gear: Hex;
  sole: Hex;
}

/** Each accent's colours (as in styles/tokens.css): the body, eyes that read on it, and the gear. */
export const RUMBI_PALETTES: Record<Accent, RumbiPalette> = {
  violeta: { body: '#8b5cf6', eyes: '#ffffff', gear: '#ffffff', sole: '#c9b8ff' },
  rojo: { body: '#e53945', eyes: '#ffffff', gear: '#ffffff', sole: '#ffb3b9' },
  naranja: { body: '#ff6a1a', eyes: '#160800', gear: '#ffffff', sole: '#ffc49e' },
  volt: { body: '#c8f53a', eyes: '#0a0d00', gear: '#10120c', sole: '#3d5700' },
  cian: { body: '#22d3ee', eyes: '#03161b', gear: '#ffffff', sole: '#0e5a73' },
  fucsia: { body: '#f0287a', eyes: '#ffffff', gear: '#ffffff', sole: '#ffb5d2' },
};

type Node = AvatarCharacter['body']['nodes'][number];

const sphere = (w: number, h: number, d: number) => ({ type: 'sphere' as const, width: w, height: h, depth: d, roundness: 1 });

export function rumbiCharacter(p: RumbiPalette): AvatarCharacter {
  const nodes: Node[] = [
    // Headband: a flattened ring that hugs the forehead, above the eyes.
    { color: p.gear, surface: sphere(200, 34, 190), position: [0, -60, 2], rotation: [0, 0, -6] },
    // Its two ends fly out behind, to the right.
    { color: p.gear, surface: { type: 'capsule', width: 26, height: 70, depth: 14, roundness: 1 }, position: [112, -54, -46], rotation: [0, 0, 62] },
    { color: p.gear, surface: { type: 'capsule', width: 22, height: 56, depth: 12, roundness: 1 }, position: [106, -34, -52], rotation: [0, 0, 96] },
    // Trainers peeking out under the body, with a sole of the accent's light tint.
    { color: p.gear, surface: sphere(86, 50, 100), position: [-50, 100, 26], rotation: [0, -10, -8] },
    { color: p.gear, surface: sphere(86, 50, 100), position: [50, 100, 26], rotation: [0, 10, 8] },
    { color: p.sole, surface: sphere(84, 16, 98), position: [-50, 120, 26], rotation: [0, -10, -8] },
    { color: p.sole, surface: sphere(84, 16, 98), position: [50, 120, 26], rotation: [0, 10, 8] },
  ];
  return {
    name: 'Rumbi',
    body: { primary: sphere(222, 212, 206), nodes },
    colors: { body: p.body, eyes: p.eyes },
    face: { eyes: { width: 1, height: 1, gap: 1, shiftY: 0.02 }, perspective: 1 },
  };
}

/** What each of Rumbi's moods plays in the engine's catalogue. */
export const EXPRESSION_STATES: Record<MascotExpression, string> = {
  neutral: 'idle',
  happy: 'happy',
  proud: 'proud',
  encouraging: 'approving',
  thinking: 'curious',
  sleepy: 'drowsy',
  concerned: 'shy',
  surprised: 'surprised',
};

/**
 * Rumbi in each accent. The character is checked against the engine's schema
 * in the tests (character.test.ts), so the app does not ship the validator.
 */
const characters = new Map<Accent, AvatarCharacter>();
export function rumbiFor(accent: Accent): AvatarCharacter {
  let c = characters.get(accent);
  if (!c) {
    c = rumbiCharacter(RUMBI_PALETTES[accent] ?? RUMBI_PALETTES.violeta);
    characters.set(accent, c);
  }
  return c;
}
