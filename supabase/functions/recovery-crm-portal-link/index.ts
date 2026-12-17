import {portalUuid,portalEmail,readPortalLink} from "./ks-customer-crm.js";
const project="https://jvmaliylbifeboxavrox.supabase.co";
const keys=(v:unknown,list:string[])=>!!v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join(",")===[...list].sort().join(",");
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get("origin")||"";
 const allowed=origin==="https://kristalstream.com"||origin==="https://www.kristalstream.com"||/^https:\/\/kristalstreams-[a-z0-9]+-djudge47-7683s-projects\.vercel\.app$/.test(origin);
 const headers={"Content-Type":"application/json","Cache-Control":"private, no-store","Vary":"Authorization, Origin",...(allowed?{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, content-type"}:{})};
 const reply=(status:number,body:unknown)=>new Response(JSON.stringify(body),{status,headers});
 if(!allowed)return reply(403,{error:"Use the Kristal Streams website."});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST"||new URL(req.url).search||!/^application\/json(?:;\s*charset=utf-8)?$/i.test(req.headers.get("content-type")||""))return reply(405,{error:"Use the CRM linking form."});
 const token=/^Bearer ([^\s]+)$/i.exec(req.headers.get("authorization")||"")?.[1];
 if(!token)return reply(401,{error:"Sign in again."});
 try{
 const publicKey=Deno.env.get("SUPABASE_ANON_KEY"),serverKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!publicKey||!serverKey)return reply(503,{error:"Service not configured."});
 const auth=await fetch(project+"/auth/v1/user",{headers:{apikey:publicKey,Authorization:"Bearer "+token},redirect:"error"});
 if(!auth.ok)return reply(401,{error:"Sign in again."});
 const user=await auth.json();
 if(!portalUuid(user?.id)||user.is_anonymous===true||!user.email_confirmed_at||user.email?.trim().toLowerCase()!=="djudge47@gmail.com")return reply(403,{error:"Authorized administrator required."});
 const raw=await req.text();if(new TextEncoder().encode(raw).length>2048)return reply(400,{error:"Invalid account review."});
 let b;try{b=JSON.parse(raw);}catch{return reply(400,{error:"Invalid account review."});}
 let rpc:string,params:Record<string,unknown>,expected:string,review;
 if(b?.action==="review"&&keys(b,["action","customerId","email"])&&portalUuid(b.customerId)&&portalEmail(b.email)&&b.email===b.email.trim().toLowerCase()){
 rpc="ks_crm_portal_link_review";expected=b.customerId;params={p_customer:expected,p_email:b.email,p_actor:user.id};
 }else if(b?.action==="link"&&keys(b,["action","review","confirmed"])&&b.confirmed===true&&keys(b.review,["customerId","panelId","username","customerName","userId","email","emailConfirmedAt","linked"])){
 try{review=readPortalLink(b.review,b.review.customerId);}catch{return reply(400,{error:"Load a new review."});}
 if(review.linked)return reply(400,{error:"Review is already linked."});
 rpc="ks_crm_portal_link_save";expected=review.customerId;params={p_customer:expected,p_user:review.userId,p_email:review.email,p_confirmed_at:review.emailConfirmedAt,p_panel:review.panelId,p_actor:user.id};
 }else return reply(400,{error:"Review and confirm ownership before linking."});
 const response=await fetch(project+"/rest/v1/rpc/"+rpc,{method:"POST",headers:{apikey:serverKey,Authorization:"Bearer "+serverKey,"Content-Type":"application/json"},body:JSON.stringify(params),redirect:"error"});
 if(!response.ok)return reply(409,{error:"No matching confirmed account, conflicting link, or changed review. Review again."});
 const next=readPortalLink(await response.json(),expected);
 if(review&&(!next.linked||next.userId!==review.userId||next.panelId!==review.panelId||next.email!==review.email))return reply(503,{error:"Link outcome could not be confirmed; review again."});
 return reply(200,{review:next});
 }catch{return reply(503,{error:"Link outcome could not be verified; review again."});}
});