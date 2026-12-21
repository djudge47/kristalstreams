import {createClient} from '@supabase/supabase-js';
import {createRuntimeHandler} from '../payment-release/_server/ks-production-runtime.js';
import {createWebsiteReceiptReader} from '../_server/ks-website-receipts.js';
const status=createRuntimeHandler('status');
const receipts=createWebsiteReceiptReader({createClient});
export default function handler(req,res){
 return req.query?.view==='receipt-history'?receipts(req,res):status(req,res);
}
