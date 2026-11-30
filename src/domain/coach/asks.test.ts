import { describe, expect, it } from 'vitest';
import sw from '../../../public/sw.js?raw';
import { ASK_KEYS, ASKS, askText, isAskKey } from './asks';

describe('Rumbi te escribe', () => {
  it('the service worker shows exactly the questions the chat puts in the conversation', () => {
    const block = sw.slice(sw.indexOf('/* ASKS:start */'), sw.indexOf('/* ASKS:end */'));
    const json = block.slice(block.indexOf('{'), block.lastIndexOf('}') + 1);
    expect(JSON.parse(json)).toEqual(ASKS);
    // Every key the worker can pick is one the app knows.
    for (const key of sw.matchAll(/'(sleep|trained|pending|rest|day)'/g)) expect(isAskKey(key[1])).toBe(true);
  });

  it("names today's session, or just «entrenar»", () => {
    expect(askText('pending', 'Pierna')).toBe('Hoy toca Pierna. ¿Te animas o lo movemos a otro día?');
    expect(askText('pending')).toBe('Hoy toca entrenar. ¿Te animas o lo movemos a otro día?');
    expect(askText('sleep')).toBe(ASKS.sleep);
  });

  it('only known keys open a question (the link carries no text)', () => {
    expect(ASK_KEYS.every(isAskKey)).toBe(true);
    expect(isAskKey('hola')).toBe(false);
    expect(isAskKey(undefined)).toBe(false);
  });
});
