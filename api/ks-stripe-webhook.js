import productionWebhook from '../payment-release/_server/ks-production-webhook.js';
export const config = {api:{bodyParser:false}};
// Registration rehearsal only: this wrapper cannot execute a live receipt,
// even if this candidate were accidentally deployed as production.
export default async function handler(req,res){
 res.setHeader('Cache-Control','no-store');
 if(process.env.VERCEL_ENV!=='preview')return res.status(503).json({code:'webhook_locked'});
 return productionWebhook(req,res);
}
