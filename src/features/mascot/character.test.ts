import { readCharacter, stateNames } from '@bible-strong/avatar-core';
import { describe, expect, it } from 'vitest';
import { ACCENTS } from '@/app/theme';
import { EXPRESSION_STATES, RUMBI_PALETTES, rumbiFor } from './character';
import { MASCOT_EXPRESSIONS } from './expression';

describe('Rumbi character', () => {
  it('is a valid character of the avatar engine in every accent', () => {
    for (const a of ACCENTS) {
      const c = rumbiFor(a.id);
      const read = readCharacter(c);
      expect(read.ok, JSON.stringify(!read.ok && read.errors[0])).toBe(true);
      expect(c.colors.body).toBe(RUMBI_PALETTES[a.id].body);
      expect(c.body.nodes.length).toBeLessThanOrEqual(16);
    }
  });

  it('plays a state of the catalogue for every mood', () => {
    for (const e of MASCOT_EXPRESSIONS) expect(stateNames).toContain(EXPRESSION_STATES[e]);
  });
});
