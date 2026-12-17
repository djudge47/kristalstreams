import {portalUuid,portalEmail,portalPaymentId,readCustomerCrm} from "./ks-customer-crm.js";
const project="https://jvmaliylbifeboxavrox.supabase.co";
Deno.serve(async (req:Request)=>{
 const origin=req.headers.get("origin")||"";
 const allowed=origin==="https://kristalstream.com"||origin==="https://www.kristalstream.com"||/^https:\/\/kristalstreams-[a-z0-9]+-djudge47-7683s-projects\.vercel\.app$/.test(origin);
 const headers={"Content-Type":"application/json","Cache-Control":"private, no-store","Vary":"Authorization, Origin",...(allowed?{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"GET, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, content-type"}:{})};
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
 if(!allowed)return reply(403,{error:"Use the Kristal Streams website."});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="GET")return reply(405,{error:"Read-only service."});
 const url=new URL(req.url),q=url.searchParams, names=[...q.keys()].sort().join(",");
 if(names!==""&&names!=="beforeAt,beforeId")return reply(400,{error:"Invalid service page."});
 const beforeAt=q.get("beforeAt"),beforeId=q.get("beforeId");
 if(names!==""&&(!beforeAt||beforeAt.length>40||!Number.isFinite(Date.parse(beforeAt))||!portalPaymentId(beforeId)))return reply(400,{error:"Invalid service page."});
 const token=/^Bearer ([^\s]+)$/i.exec(req.headers.get("authorization")||"")?.[1];
 if(!token)return reply(401,{error:"Sign in again."});
 try{
 const publicKey=Deno.env.get("SUPABASE_ANON_KEY"),serverKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!publicKey||!serverKey)return reply(503,{error:"Service not configured."});
 const auth=await fetch(project+"/auth/v1/user",{headers:{apikey:publicKey,Authorization:"Bearer "+token},redirect:"error"});
 if(!auth.ok)return reply(401,{error:"Sign in again."});
 const user=await auth.json();
 if(!portalUuid(user?.id)||user.is_anonymous===true||!user.email_confirmed_at||!portalEmail(user.email))return reply(403,{error:"Confirmed account required."});
 const response=await fetch(project+"/rest/v1/rpc/ks_client_crm_snapshot_v2",{method:"POST",headers:{apikey:serverKey,Authorization:"Bearer "+serverKey,"Content-Type":"application/json"},body:JSON.stringify({p_user:user.id,p_email:user.email.trim().toLowerCase(),p_before_at:beforeAt,p_before_id:beforeId}),redirect:"error"});
 if(!response.ok)return reply(503,{error:"Service details unavailable."});
 const snapshot=readCustomerCrm(await response.json(),user.id,true);
 const payments=snapshot.payments.slice(0,20),last=payments.at(-1);
 return reply(200,{...snapshot,payments,nextCursor:snapshot.payments.length>20&&last?{paidAt:last.paidAt,id:last.id}:null});
 }catch{return reply(503,{error:"Service details unavailable."});}
});