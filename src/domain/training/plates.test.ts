import { describe, expect, it } from 'vitest';
import { DEFAULT_PLATE_SETUP, barWeight, inventory, loadBar, normalizePlateSetup, type PlateSetup } from './plates';

const setup = (over: Partial<PlateSetup> = {}): PlateSetup => ({ ...DEFAULT_PLATE_SETUP, ...over });

describe('plates', () => {
  it('loads the usual plates largest first', () => {
    const r = loadBar(100, setup());
    expect(r.exact).toEqual({ perSide: [25, 15], total: 100 });
    expect(loadBar(62.5, setup()).exact!.perSide).toEqual([20, 1.25]);
    expect(loadBar(20, setup()).exact).toEqual({ perSide: [], total: 20 });
    expect(loadBar(15, setup()).exact).toBeUndefined();
  });

  it('works with the pairs someone actually has', () => {
    // Two pairs of 10 and one of 5: 70 kg needs 25 a side, made as 10 + 10 + 5.
    const home = setup({ pairs: { '10': 2, '5': 1 } });
    expect(loadBar(70, home).exact!.perSide).toEqual([10, 10, 5]);
    // 80 kg would need 30 a side: the closest are 70 and nothing above.
    const r = loadBar(80, home);
    expect(r.exact).toBeUndefined();
    expect(r.below!.total).toBe(70);
    expect(r.above).toBeUndefined();
    // 62.5 can't be made: 60 below, 70 above.
    const mid = loadBar(62.5, home);
    expect(mid.below!.total).toBe(60);
    expect(mid.above!.total).toBe(70);
  });

  it('uses the weight of the chosen bar, which can be changed', () => {
    const s = setup({ bar: 'ez', barKg: { ez: 8 } });
    expect(barWeight(s)).toBe(8);
    expect(loadBar(28, s).exact!.perSide).toEqual([10]);
    expect(loadBar(70, s, 'hex').exact!.perSide).toEqual([20, 2.5]);
  });

  it('prefers fewer plates', () => {
    const s = setup({ pairs: { '20': 1, '15': 2, '10': 2, '5': 4 } });
    expect(loadBar(80, s).exact!.perSide).toEqual([20, 10]);
  });

  it('reads stored setups defensively', () => {
    expect(normalizePlateSetup(null)).toEqual(DEFAULT_PLATE_SETUP);
    const n = normalizePlateSetup({ bar: 'nope', barKg: { ez: 9, hex: -1 }, pairs: { '2.5': 3, '0': 4, '7.5': 'x', '1.25': null } });
    expect(n.bar).toBe('olympic');
    expect(n.barKg).toEqual({ ez: 9 });
    expect(n.pairs).toEqual({ '2.5': 3, '1.25': null });
    expect(inventory(n)).toEqual([{ kg: 2.5, count: 3 }, { kg: 1.25, count: Infinity }]);
  });
});
