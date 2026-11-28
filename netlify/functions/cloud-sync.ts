import { syncRoute } from '../lib/cloud/routes';
import { blobsKV, storeName } from '../lib/cloud/store';

/**
 * GET ?op=status|me|pull&since=N · POST ?op=push|snapshot
 * The encrypted change log of the signed-in account. The server stores and
 * hands back ciphertext it cannot read.
 */

export default async (req: Request, context?: { deploy?: { context?: string } }) =>
  syncRoute(req, await blobsKV(storeName(context?.deploy?.context)));

// Static literal: Netlify reads this object without running the code.
export const config = {
  method: ['GET', 'POST'],
  rateLimit: { windowLimit: 240, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
