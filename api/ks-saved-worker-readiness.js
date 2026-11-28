import {createReadinessWorker} from '../_server/ks-saved-readiness-worker.js';
import {createPrivateTransport,readVerifiedTokenClaims} from '../_server/ks-private-worker-transport.js';
const read=createReadinessWorker(),transport=createPrivateTransport();
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');res.setHeader('Vary','Authorization');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='GET')res.setHeader('Allow','GET');
 const out=await read({method:req.method,authorization:req.headers?.authorization});
 if(out.status!==200)return res.status(out.status).json(out.body);
 try {
  // The exact token was independently verified by the Supabase gateway twice.
  const claims=readVerifiedTokenClaims(req.headers.authorization.slice(7));
  const direct=await transport.preflight(claims);
  return res.status(200).json({...out.body,...direct});
 }catch{return res.status(503).json({error:'Private worker readiness unavailable. No account was created.',mayDispatch:false});}
}
