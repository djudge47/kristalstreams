import assert from 'node:assert/strict';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const uid='11111111-1111-4111-8111-111111111111',request='22222222-2222-4222-8222-222222222222';
const epoch=Math.floor(Date.now()/1000);
const scope={userId:uid,email:'fresh@example.invalid',requestId:request,origin:'https://kristalstreams-fixture-djudge47-7683s-projects.vercel.app',startEpoch:epoch-60,createUntil:epoch+300};
const env={SUPABASE_URL:'https://jvmaliylbifeboxavrox.supabase.co',SUPABASE_ANON_KEY:'fictional-anon',SUPABASE_SERVICE_ROLE_KEY:'fictional-service',STRIPE_SANDBOX_SECRET_KEY:'sk_test_Fictional',STRIPE_SANDBOX_WEBHOOK_SECRET:'whsec_Fictional',KS_SANDBOX_NEW_SERVICE_SCOPE:JSON.stringify(scope)};
let handler,client;
globalThis.Deno={env:{get:key=>env[key]},serve:fn=>{handler=fn}};
globalThis.createClient=(...args)=>client(...args);
globalThis.Stripe=class{};
globalThis.fetch=async()=>{throw Error('Unexpected transport')};
const dir=await mkdtemp(join(tmpdir(),'ks9g-'));
let count=0;
async function check(name,fn){await fn();count++;console.log('PASS: '+name);}
const fixed='11111111-2222-4333-8444-555555555555';
const row={user_id:uid,customer_email:scope.email,return_origin:scope.origin,request_id:request,kind:'new_service',binding_version:1,livemode:false,tier:'bronze',connections:1,duration_days:30,amount_cents:2000,currency:'usd',created_epoch:epoch,expires_epoch:epoch+3600,checkout_session_id:'cs_test_FictionalNew',bound_at:new Date(epoch*1000).toISOString()};
const session={id:row.checkout_session_id,livemode:false,mode:'payment',status:'complete',payment_status:'paid',client_reference_id:uid,customer_email:scope.email,currency:'usd',amount_total:2000,amount_subtotal:2000,expires_at:row.expires_epoch,payment_intent:'pi_FictionalNew',metadata:{user_id:uid,plan:'bronze',interval:'monthly',price:'20',connections:'1',duration_days:'30',checkout_binding_version:'1',checkout_request_id:request,purchase_kind:'new_service'}};
const intent={checkout_session_id:row.checkout_session_id,user_id:uid,kind:'new_service',new_service_attested:true,source:'authenticated_checkout',captured_at:row.bound_at};
const pi={id:session.payment_intent,livemode:false,status:'succeeded',amount:2000,amount_received:2000,currency:'usd',latest_charge:{object:'charge',id:'ch_Fictional',livemode:false,payment_intent:session.payment_intent,currency:'usd',amount:2000,amount_captured:2000,captured:true,paid:true,status:'succeeded',amount_refunded:0,refunded:false,disputed:false}};
function makeAdmin(r,s,route,charge,i,requests){
 return {from(name){assert.equal(name,'ks_setup_purchase_intents');return {select(){return this},eq(){return this},async maybeSingle(){return {data:i,error:null}}}},
 async rpc(name,args){requests.push(name);if(name==='ks_record_paid_checkout'){assert.equal(args.p_user_id,r.user_id);assert.equal(args.p_livemode,false);return {data:{ok:true,payment_recorded:true,receipt_reference:s.id,account_id:r.user_id,test_mode:true,activated:false,provider_activated:false,order_queued:true,replayed:true,queue_replayed:true}};}
 if(name==='ks_route_sandbox_receipt')return {data:{ok:true,reference:s.id,account_id:r.user_id,test_mode:true,request_kind:r.kind,routed_at:r.bound_at,replayed:true,...route}};
 throw Error('Unexpected RPC: '+name);}};
}
try{
for(const slug of ['recovery-package-checkout','recovery-sandbox-stripe-webhook']){
 const path='supabase/functions/'+slug+'/index.ts';
 const code=(await readFile(path,'utf8')).replace(/^import .*;\r?\n/gm,'');
 const temp=join(dir,slug+'.mts');
 await writeFile(temp,code+'\nexport {readNewServiceScope,validRow,validSession,validIntent,settledNewCharge,verifyAndRecord,routeVerifiedSandbox,NEW_SCOPE,EMAIL,REQUEST,OLD_REQUEST,ORIGIN,OLD_ORIGIN};\n');
 const m=await import(pathToFileURL(temp).href);
 const prefix=slug+': ';
 await check(prefix+'scope is absent by default and rejects malformed, old or oversized scopes',()=>{assert.equal(m.readNewServiceScope(undefined),null);assert.equal(m.readNewServiceScope('{}'),null);for(const patch of [{requestId:m.REQUEST},{email:m.EMAIL},{origin:m.ORIGIN},{createUntil:epoch+7200},{userId:'bad'},{unknown:true}])assert.equal(m.readNewServiceScope(JSON.stringify({...scope,...patch})),null);assert.deepEqual(m.NEW_SCOPE,scope)});
 await check(prefix+'new row is pinned to exact account, request, origin, plan and time',()=>{assert.equal(m.validRow(row,uid),true);for(const patch of [{user_id:fixed},{request_id:m.REQUEST},{kind:'renewal'},{kind:'requires_review'},{livemode:true},{binding_version:2},{return_origin:m.ORIGIN},{customer_email:m.EMAIL},{connections:2},{amount_cents:2001},{created_epoch:scope.createUntil}])assert.equal(m.validRow({...row,...patch},uid),false);assert.equal(m.validRow(row,fixed),false)});
 await check(prefix+'new metadata and intent bind to the immutable checkout',()=>{assert.equal(m.validSession(session,row,uid),true);assert.equal(m.validIntent(intent,row),true);for(const patch of [{purchase_kind:'requires_review'},{checkout_request_id:m.REQUEST},{user_id:fixed},{price:'75'}])assert.equal(m.validSession({...session,metadata:{...session.metadata,...patch}},row,uid),false);for(const patch of [{new_service_attested:false},{kind:'requires_review'},{user_id:fixed},{captured_at:new Date((epoch+1)*1000).toISOString()}])assert.equal(m.validIntent({...intent,...patch},row),false)});
 await check(prefix+'new payment must be captured, paid, unrefunded and undisputed',()=>{assert.equal(m.settledNewCharge(pi,session,row),true);for(const patch of [{refunded:true},{amount_refunded:1},{disputed:true},{captured:false},{amount_captured:1999},{paid:false},{livemode:true},{payment_intent:'pi_Other'}])assert.equal(m.settledNewCharge({...pi,latest_charge:{...pi.latest_charge,...patch}},session,row),false);assert.equal(m.settledNewCharge({...pi,latest_charge:'ch_Fictional'},session,row),false)});
 async function verify(r,s,i,p,route,fail=false){
  const calls=[],urls=[];
  globalThis.fetch=async(url,options)=>{assert.equal(options.method,'GET');assert.equal(options.redirect,'error');const u=new URL(url);assert.equal(u.origin,'https://api.stripe.com');urls.push(u);return Response.json(u.pathname.includes('/checkout/sessions/')?s:p)};
  const admin=makeAdmin(r,s,route,p,i,calls);
  if(fail)await assert.rejects(()=>m.verifyAndRecord(admin,r,r.user_id));
  else {const res=await m.verifyAndRecord(admin,r,r.user_id);assert.equal(res.activated,false);assert.equal(res.provider_activated,false);assert.equal(res.review_destination,route.destination);}
  return {calls,urls};
 }
 await check(prefix+'new receipt records then routes with expanded charge, no provider writes',async()=>{const v=await verify(row,session,intent,pi,{destination:'new_service_review',reason:'new_service_requested'});assert.deepEqual(v.calls,['ks_record_paid_checkout','ks_route_sandbox_receipt']);assert.equal(v.urls[1].searchParams.get('expand[]'),'latest_charge')});
 await check(prefix+'refunded charge stops before receipt or routing RPC',async()=>{const v=await verify(row,session,intent,{...pi,latest_charge:{...pi.latest_charge,refunded:true,amount_refunded:2000}},{destination:'new_service_review',reason:'new_service_requested'},true);assert.deepEqual(v.calls,[])});
 await check(prefix+'new service may stop for existing service, never route as renewal',async()=>{await verify(row,session,intent,pi,{destination:'manual_review',reason:'existing_service'});await verify(row,session,intent,pi,{destination:'renewal_review',reason:'approved_service_link'},true)});
 await check(prefix+'old Bronze and Silver requests stay manual review and keep legacy retrieval',async()=>{
 for(const [id,origin,tier,connections,days,cents,interval] of [[m.OLD_REQUEST,m.OLD_ORIGIN,'bronze',1,30,2000,'monthly'],[m.REQUEST,m.ORIGIN,'silver',2,90,7500,'3 months']]){
 const r={...row,user_id:fixed,customer_email:m.EMAIL,return_origin:origin,request_id:id,kind:'requires_review',tier,connections,duration_days:days,amount_cents:cents,checkout_session_id:'cs_test_Legacy'};
 const s={...session,id:r.checkout_session_id,client_reference_id:fixed,customer_email:m.EMAIL,amount_total:cents,amount_subtotal:cents,metadata:{...session.metadata,user_id:fixed,plan:tier,connections:String(connections),duration_days:String(days),price:String(cents/100),interval,checkout_request_id:id,purchase_kind:'requires_review'}};
 const i={...intent,checkout_session_id:r.checkout_session_id,user_id:fixed,kind:r.kind,new_service_attested:false};
 const p={...pi,amount_received:cents,latest_charge:undefined};
 assert.equal(m.validRow(r,fixed),true);const v=await verify(r,s,i,p,{destination:'manual_review',reason:'review_requested'});assert.equal(v.urls[1].search,'');assert.deepEqual(v.calls,['ks_record_paid_checkout','ks_route_sandbox_receipt']);
 assert.equal(m.validRow({...r,kind:'new_service'},fixed),false);
 }
 });
 if(slug==='recovery-package-checkout'){
 await check(prefix+'new origin requires exact authenticated user and explicit selection before any Stripe transport',async()=>{
 let actor={id:uid,email:scope.email,email_confirmed_at:new Date().toISOString(),is_anonymous:false};let transport=0,rpcs=0;
 globalThis.fetch=async()=>{transport++;throw Error('Forbidden test transport')};
 client=(_url,key)=>key==='fictional-anon'?{auth:{getUser:async()=>({data:{user:actor}})}}:{from(name){assert.equal(name,'profiles');return{select(){return this},eq(){return this},maybeSingle:async()=>({data:{id:actor.id,email:actor.email}})}} ,rpc:async()=>{rpcs++;throw Error('Forbidden test RPC')}};
 const base={action:'create',plan:'bronze',connections:1,price:20,interval:'monthly'};
 const invoke=(b,origin=scope.origin)=>handler(new Request('https://example.invalid',{method:'POST',headers:{origin,authorization:'Bearer fixture'},body:JSON.stringify(b)}));
 assert.equal((await invoke(base)).status,400);
 assert.equal((await invoke({...base,purchaseKind:'renewal'})).status,400);
 assert.equal((await invoke({...base,purchaseKind:'new_service',connections:2,price:35})).status,403);
 assert.equal((await invoke({...base,purchaseKind:'new_service'},'https://unapproved.invalid')).status,403);
 actor={...actor,id:fixed};assert.equal((await invoke({...base,purchaseKind:'new_service'})).status,403);
 assert.equal(transport,0);assert.equal(rpcs,0);
 });
 }
}
assert.equal(count,17);console.log('PASS: '+count+' isolated exact-source checkout checks');
}finally{await rm(dir,{recursive:true,force:true})}
