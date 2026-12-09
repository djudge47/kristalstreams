import {createClient} from '@supabase/supabase-js';
import Stripe from 'stripe';
import {createRestoredCrmReadRoute} from '../_server/ks-restored-crm-read-route.js';
import { createAdminRoombaHandler } from '../_server/ks-roomba-admin.js';
import { createRoombaPreviewHandler } from '../_server/ks-roomba-preview.js';
import { createTwentyFourMonthSandboxCheckout } from '../_server/ks-24-month-sandbox-checkout-route.js';

export const config={api:{bodyParser:{sizeLimit:'16kb'}}};
export const maxDuration=60;
const readCrm = createRestoredCrmReadRoute({createClient});
const openSandboxCheckout = createTwentyFourMonthSandboxCheckout({
  createClient,
  createStripe: key => new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 }),
});
const readPackages = createAdminRoombaHandler({
  createClient,
  dataKind: 'packages',
  accountHandler: createRoombaPreviewHandler({ readAction: 'packages' }),
});
const checkDirectXui = createAdminRoombaHandler({
  createClient,
  dataKind: 'direct-check',
  accountHandler: createRoombaPreviewHandler({ directProbe: true }),
});

export default function handler(req, res) {
  if (req.query?.view === 'direct-xui-check') return checkDirectXui(req, res);
  if (req.query?.view === 'sandbox-checkout-24-months') return openSandboxCheckout(req, res);
  if (req.query?.view === 'package-review') return readPackages(req, res);
  return readCrm(req, res);
}
