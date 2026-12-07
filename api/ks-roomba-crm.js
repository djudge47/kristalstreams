import {createClient} from '@supabase/supabase-js';
import {createRestoredCrmReadRoute} from '../_server/ks-restored-crm-read-route.js';
export const config={api:{bodyParser:false}};
export const maxDuration=60;
export default createRestoredCrmReadRoute({createClient});
