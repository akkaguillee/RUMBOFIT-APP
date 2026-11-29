import { blobsKV } from '../lib/cloud/store';
import { pushStoreName } from '../lib/push';
import { pushRoute } from '../lib/pushRoutes';

/**
 * Rumbi's notifications: the public key, and subscribing, unsubscribing or
 * sending a test to this device. See lib/push.ts for what is stored.
 */

export default async (req: Request, context?: { deploy?: { context?: string } }) => pushRoute(req, await blobsKV(pushStoreName(context?.deploy?.context)));

// Static literal: Netlify reads this object without running the code.
export const config = {
  rateLimit: { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
