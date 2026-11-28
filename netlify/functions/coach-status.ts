import { coachConfigured } from '../lib/coach';
import { assertMethod, assertSameSite, handle, json } from '../lib/http';

/**
 * GET → { ok, ai }
 * Whether the server can run the AI coach, so the app can offer the plan
 * builder on the device instead. Only a boolean: never the key itself.
 */

export default (req: Request) =>
  handle(async () => {
    assertMethod(req, 'GET');
    assertSameSite(req);
    return json({ ok: true, ai: coachConfigured() });
  });

// Static literal: Netlify reads this object without running the code.
export const config = {
  method: 'GET',
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
