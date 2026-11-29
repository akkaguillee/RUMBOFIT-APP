/**
 * Loading a bar with the plates someone actually has: which bars (each with
 * its real weight, editable) and how many pairs of each plate. When the exact
 * load can't be made, the closest loads below and above are offered.
 */

export const PLATE_SETUP_KEY = 'plateSetup';

export type BarId = 'olympic' | 'women' | 'technique' | 'ez' | 'hex' | 'smith' | 'custom';

export interface BarType {
  id: BarId;
  name: string;
  /** Usual weight; gyms vary, so it can be changed. */
  kg: number;
  hint: string;
}

export const BAR_TYPES: BarType[] = [
  { id: 'olympic', name: 'Olímpica', kg: 20, hint: '2,2 m, la del rack' },
  { id: 'women', name: 'Olímpica 15', kg: 15, hint: 'Más fina y corta' },
  { id: 'technique', name: 'Técnica', kg: 10, hint: 'Ligera, para aprender' },
  { id: 'ez', name: 'Barra Z', kg: 10, hint: 'Curl y press francés; suele pesar 7–12 kg' },
  { id: 'hex', name: 'Hexagonal', kg: 25, hint: 'Peso muerto con barra hexagonal; 20–30 kg' },
  { id: 'smith', name: 'Multipower', kg: 15, hint: 'Depende del contrapeso; pregunta en tu gimnasio' },
  { id: 'custom', name: 'Mi barra', kg: 20, hint: 'Pon lo que pesa la tuya' },
];

export const STANDARD_PLATES = [25, 20, 15, 10, 5, 2.5, 1.25, 0.5];

export interface PlateSetup {
  bar: BarId;
  /** Weight of each bar as used in this gym. */
  barKg: Partial<Record<BarId, number>>;
  /** Pairs available of each plate (kg as a string key, e.g. "2.5"); null means "as many as needed". */
  pairs: Record<string, number | null>;
}

export const DEFAULT_PLATE_SETUP: PlateSetup = {
  bar: 'olympic',
  barKg: {},
  pairs: { '25': null, '20': null, '15': null, '10': null, '5': null, '2.5': null, '1.25': null },
};

const plateKey = (kg: number) => String(Math.round(kg * 100) / 100);

export function normalizePlateSetup(raw: unknown): PlateSetup {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<PlateSetup>;
  const bar = BAR_TYPES.some((b) => b.id === o.bar) ? (o.bar as BarId) : DEFAULT_PLATE_SETUP.bar;
  const barKg: PlateSetup['barKg'] = {};
  for (const b of BAR_TYPES) {
    const v = o.barKg?.[b.id];
    if (typeof v === 'number' && v >= 0 && v <= 60) barKg[b.id] = v;
  }
  const pairs: PlateSetup['pairs'] = {};
  const given = o.pairs && typeof o.pairs === 'object' ? o.pairs : DEFAULT_PLATE_SETUP.pairs;
  for (const [k, v] of Object.entries(given)) {
    const kg = Number(k);
    if (!(kg > 0 && kg <= 50)) continue;
    if (v === null) pairs[plateKey(kg)] = null;
    else if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 20) pairs[plateKey(kg)] = v;
  }
  return { bar, barKg, pairs: Object.keys(pairs).length ? pairs : { ...DEFAULT_PLATE_SETUP.pairs } };
}

export const barWeight = (s: PlateSetup, id: BarId = s.bar) => s.barKg[id] ?? BAR_TYPES.find((b) => b.id === id)!.kg;

/** The plates someone has, largest first; `count` is pairs (Infinity when unlimited). */
export function inventory(s: PlateSetup): { kg: number; count: number }[] {
  return Object.entries(s.pairs)
    .filter(([, v]) => v !== 0)
    .map(([k, v]) => ({ kg: Number(k), count: v === null ? Infinity : v }))
    .sort((a, b) => b.kg - a.kg);
}

export interface BarLoad {
  /** Plates on each side, largest first. */
  perSide: number[];
  /** Total on the bar with those plates. */
  total: number;
}

export interface LoadResult {
  bar: number;
  target: number;
  /** The exact load, when it can be made. */
  exact?: BarLoad;
  /** Otherwise, the closest below and above. */
  below?: BarLoad;
  above?: BarLoad;
}

const UNIT = 4; // quarter kilos, so 1.25 and 0.25 plates are whole numbers

/** Fewer plates; on a tie, the bigger plates (how a bar is loaded at the gym). */
function better(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return a.length < b.length;
  const x = [...a].sort((m, n) => n - m);
  const y = [...b].sort((m, n) => n - m);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i]! > y[i]!;
  return false;
}

/**
 * Every per-side total that can be made with the plates, each with the fewest
 * plates: a bounded knapsack over quarter kilos, with each plate's pairs split
 * into bundles of 1, 2, 4… so every count stays reachable.
 */
function reachable(plates: { kg: number; count: number }[], maxSide: number): (number[] | undefined)[] {
  const max = Math.round(maxSide * UNIT);
  const items: { w: number; kg: number; n: number }[] = [];
  for (const p of plates) {
    const w = Math.round(p.kg * UNIT);
    if (w <= 0) continue;
    let left = Math.min(p.count, Math.floor(max / w));
    for (let n = 1; left > 0; n *= 2) {
      const take = Math.min(n, left);
      items.push({ w: w * take, kg: p.kg, n: take });
      left -= take;
    }
  }
  const best: (number[] | undefined)[] = Array.from({ length: max + 1 }, () => undefined);
  best[0] = [];
  for (const it of items) {
    for (let s = max; s >= it.w; s--) {
      const prev = best[s - it.w];
      if (!prev) continue;
      const cand = [...prev, ...Array.from({ length: it.n }, () => it.kg)];
      if (!best[s] || better(cand, best[s]!)) best[s] = cand;
    }
  }
  return best;
}

export function loadBar(target: number, s: PlateSetup, barId: BarId = s.bar): LoadResult {
  const bar = barWeight(s, barId);
  const plates = inventory(s);
  const side = (target - bar) / 2;
  if (side < 0) return { bar, target };
  const maxSide = side + (plates[plates.length - 1]?.kg ?? 1.25) * 8 + 25;
  const table = reachable(plates, maxSide);
  const at = (i: number): BarLoad | undefined => (table[i] ? { perSide: [...table[i]!].sort((a, b) => b - a), total: bar + (2 * i) / UNIT } : undefined);
  const want = Math.round(side * UNIT);
  if (Math.abs(side * UNIT - want) < 1e-6 && table[want]) return { bar, target, exact: at(want) };
  let below: BarLoad | undefined;
  for (let i = Math.min(Math.floor(side * UNIT + 1e-6), table.length - 1); i >= 0; i--) if ((below = at(i))) break;
  let above: BarLoad | undefined;
  for (let i = Math.ceil(side * UNIT - 1e-6); i < table.length; i++) if ((above = at(i))) break;
  return { bar, target, below, above: above && above.total > target ? above : undefined };
}
