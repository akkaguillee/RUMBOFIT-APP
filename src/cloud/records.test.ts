import { describe, expect, it } from 'vitest';
import { fingerprint, outbound, SYNCED_TABLES } from './records';

describe('what the cloud sync carries', () => {
  it('never the progress photos, nor the profile photo', () => {
    expect(SYNCED_TABLES).not.toContain('photos');
    expect(SYNCED_TABLES).toContain('measurements');
    expect(outbound('profile', { id: 'me', name: 'Ana', photo: 'data:image/jpeg;base64,AAAA' })).toEqual({ id: 'me', name: 'Ana' });
    expect(fingerprint('profile', { id: 'me', photo: 'x' })).toBe(fingerprint('profile', { id: 'me' }));
  });
});
