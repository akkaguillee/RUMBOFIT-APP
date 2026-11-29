import { describe, expect, it } from 'vitest';
import { ALL_ON, PRESETS, normalizeModules, presetOf, sectionHidden, topicAllowed } from './modules';

describe('modules', () => {
  it('starts with everything on and reads stored choices defensively', () => {
    expect(normalizeModules(undefined)).toEqual(ALL_ON);
    expect(normalizeModules({ habits: false, x: true, body: 'no' })).toEqual({ ...ALL_ON, habits: false });
    // Never everything off.
    expect(normalizeModules({ training: false, body: false, habits: false, milestones: false })).toEqual(ALL_ON);
  });

  it('recognises the presets', () => {
    for (const p of PRESETS) expect(presetOf(p.modules)).toBe(p.id);
    expect(presetOf({ ...ALL_ON, habits: false })).toBe('train-body');
    expect(presetOf({ ...ALL_ON, milestones: false })).toBeUndefined();
  });

  it('hides only the sections and tips of modules that are off', () => {
    const train = PRESETS.find((p) => p.id === 'train')!.modules;
    expect(sectionHidden('/habitos', train)).toBe(true);
    expect(sectionHidden('/entreno', train)).toBe(false);
    expect(sectionHidden('/', train)).toBe(false);
    expect(sectionHidden('/perfil', train)).toBe(false);
    expect(topicAllowed('water', train)).toBe(false);
    expect(topicAllowed('training', train)).toBe(true);
    expect(topicAllowed('sleep', train)).toBe(true);
  });
});
