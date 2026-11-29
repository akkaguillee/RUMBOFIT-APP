import { blobsKV } from '../lib/cloud/store';
import { PushService, pushStoreName } from '../lib/push';

/**
 * Every 10 minutes: sends the reminders whose time has come (in each
 * person's time zone), once a day each. Scheduled functions only run on the
 * published site.
 */

export default async (_req: Request, context?: { deploy?: { context?: string } }) => {
  const result = await new PushService(await blobsKV(pushStoreName(context?.deploy?.context))).run();
  console.log('[push] run', result);
  return new Response(null, { status: 204 });
};

// Static literal: Netlify reads this object without running the code.
export const config = { schedule: '*/10 * * * *' };
