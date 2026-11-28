import {createOneOrderWorker} from '../review-only/step12f/ks-one-order-worker.js';
import {armed} from '../review-only/step12f/ks-execution-db.js';
const run=createOneOrderWorker();
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Vary','Authorization');res.setHeader('X-Content-Type-Options','nosniff');
 if(process.env.VERCEL_ENV!=='preview')return res.status(404).json({state:'unavailable',mayDispatch:false});
 if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({state:'method_not_allowed',mayDispatch:false});}
 const origin='https://'+process.env.VERCEL_URL;
 if(req.headers?.origin!==origin||req.headers?.host!==process.env.VERCEL_URL||!/^application\/json(?:;|$)/i.test(req.headers?.['content-type']||''))return res.status(403).json({state:'origin_required',mayDispatch:false});
 if(!armed(process.env))return res.status(423).json({state:'locked',mayDispatch:false});
 if(typeof req.headers?.authorization!=='string'||req.headers.authorization.length>10000||!/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(req.headers.authorization))return res.status(401).json({state:'administrator_required',mayDispatch:false});
 if(!req.body||Object.keys(req.body).sort().join(',')!=='confirmation,expectedBalanceUnits')return res.status(400).json({state:'invalid_request',mayDispatch:false});
 const out=await run({authorization:req.headers.authorization,confirmation:req.body.confirmation,expectedBalanceUnits:req.body.expectedBalanceUnits});
 return res.status(out.state==='credentials_ready'?200:409).json(out);
}
