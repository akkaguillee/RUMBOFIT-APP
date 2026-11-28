import { parseJob, runCoachJob } from '../lib/coach';
import { assertMethod, assertSameSite, handle, HttpError, readJson } from '../lib/http';

/**
 * POST { task, text?, proposal?, adapt?, payload } → a stream of JSON lines:
 *   {"t":"ping","s":12}            while the coach works (keeps phones on mobile data connected)
 *   {"t":"result","data":{…}}      the validated answer
 *   {"t":"error","code","message"} when it could not answer
 * The payload is built on the device from an allowlist and nothing is stored.
 */

const MAX_BODY = 300_000;

export default (req: Request) =>
  handle(async () => {
    assertMethod(req, 'POST');
    assertSameSite(req);
    const job = parseJob(await readJson(req, MAX_BODY));
    const encoder = new TextEncoder();
    const started = Date.now();

    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (line: unknown) => controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
        let last = 0;
        const ping = () => {
          const now = Date.now();
          if (now - last < 2_000) return;
          last = now;
          send({ t: 'ping', s: Math.round((now - started) / 1000) });
        };
        const timer = setInterval(ping, 4_000);
        try {
          send({ t: 'ping', s: 0 });
          const data = await runCoachJob(job, ping);
          send({ t: 'result', data });
        } catch (e) {
          if (e instanceof HttpError) send({ t: 'error', code: e.code, message: e.message });
          else {
            console.error('[coach] unexpected error', e instanceof Error ? e.message : e);
            send({ t: 'error', code: 'upstream', message: 'El coach no ha podido responder. Inténtalo de nuevo.' });
          }
        } finally {
          clearInterval(timer);
          controller.close();
        }
      },
    });

    return new Response(body, {
      status: 200,
      headers: {
        'content-type': 'application/x-ndjson; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  });

// Static literal: Netlify reads this object without running the code.
export const config = {
  method: 'POST',
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
