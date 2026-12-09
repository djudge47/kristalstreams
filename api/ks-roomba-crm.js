import {createClient} from '@supabase/supabase-js';
import {createRestoredCrmReadRoute} from '../_server/ks-restored-crm-read-route.js';
import { createAdminRoombaHandler } from '../_server/ks-roomba-admin.js';
import { createRoombaPreviewHandler } from '../_server/ks-roomba-preview.js';

export const config={api:{bodyParser:{sizeLimit:'16kb'}}};
export const maxDuration=60;
const readCrm = createRestoredCrmReadRoute({createClient});
const readPackages = createAdminRoombaHandler({
  createClient,
  dataKind: 'packages',
  accountHandler: createRoombaPreviewHandler({ readAction: 'packages' }),
});

export default function handler(req, res) {
  if (req.query?.view === 'package-review') return readPackages(req, res);
  return readCrm(req, res);
}
