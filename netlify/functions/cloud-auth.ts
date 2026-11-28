import { authRoute } from '../lib/cloud/routes';
import { blobsKV, storeName } from '../lib/cloud/store';

/**
 * POST ?op=register|login|recover-start|recover-finish|logout|password|recovery-code|delete
 * Accounts for syncing between devices. Passwords and recovery codes never
 * reach the server: only proofs derived from them on the device.
 */

export default async (req: Request, context?: { deploy?: { context?: string } }) =>
  authRoute(req, await blobsKV(storeName(context?.deploy?.context)));

// Static literal: Netlify reads this object without running the code.
export const config = {
  method: 'POST',
  rateLimit: { windowLimit: 20, windowSize: 60, aggregateBy: ['ip', 'domain'] },
};
