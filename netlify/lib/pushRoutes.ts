import { assertSameSite, handle, HttpError, json, readJson } from './http';
import { PushService } from './push';
import type { KV } from './cloud/store';

/**
 * GET  ?op=key                         → { ok, publicKey }
 * POST ?op=subscribe   { subscription, tz, reminders }
 * POST ?op=unsubscribe { endpoint, auth }
 * POST ?op=test        { endpoint, auth }
 */
export function pushRoute(req: Request, kv: KV, service = new PushService(kv)): Promise<Response> {
  return handle(async () => {
    assertSameSite(req);
    const op = new URL(req.url).searchParams.get('op');
    if (req.method === 'GET' && op === 'key') return json({ ok: true, publicKey: await service.publicKey() });
    if (req.method !== 'POST') throw new HttpError('method', 'Método no permitido.', 405);
    const body = await readJson(req, 8_000, 'La petición es demasiado grande.');
    if (op === 'subscribe') return json({ ok: true, ...(await service.subscribe(body)) });
    if (op === 'unsubscribe') {
      await service.unsubscribe(body);
      return json({ ok: true });
    }
    if (op === 'test') {
      await service.test(body);
      return json({ ok: true });
    }
    throw new HttpError('not_found', 'Operación desconocida.', 404);
  });
}
