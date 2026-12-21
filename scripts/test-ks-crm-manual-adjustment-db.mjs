import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
if(!process.env.KS_PGLITE_MODULE)throw Error('Set KS_PGLITE_MODULE to the disposable PGlite module path');
const {PGlite}=await import(pathToFileURL(process.env.KS_PGLITE_MODULE).href);
const db=new PGlite();
const customer='11111111-1111-4111-8111-111111111111',actor='22222222-2222-4222-8222-222222222222',protectedId='33333333-3333-4333-8333-333333333333',trialId='44444444-4444-4444-8444-444444444444';
try {
 await db.exec(`create role anon; create role authenticated; create role service_role;
 create table public.iptv_customers(id uuid primary key, external_id bigint, package_name text, connections_allowed integer,
 expiration_at timestamptz, account_status text, monthly_price numeric, renewal_at timestamptz,
 source text, payment_status text, trial boolean, iptv_password text);
 create table public.iptv_customer_activity(customer_id uuid,activity_type text,title text,details text);
 create table public.iptv_payments(customer_id uuid);
 grant select,update on public.iptv_customers to service_role;
 grant insert on public.iptv_customer_activity to service_role;
 insert into public.iptv_customers values
 ('${customer}',1261888,'12 Months + 1 connection',1,'2020-12-19T17:11:48Z','active',null,null,'manual',null,false,'fixture-secret'),
 ('${protectedId}',3363337,'12 Months + 1 connection',1,'2020-12-19T17:11:48Z','active',null,null,'roomba_preview_paid','preview_test',false,'fixture-protected'),
 ('${trialId}',3382750,'Trial · 36 hours',1,'2020-12-19T17:11:48Z','active',null,null,'manual','trial',true,'fixture-trial');`);
 await db.exec(await readFile(new URL('./ks-crm-manual-adjustment-schema.sql',import.meta.url),'utf8'));
 const before={package_name:'12 Months + 1 connection',connections_allowed:1,expiration_at:'2020-12-19T17:11:48.000Z',account_status:'active',monthly_price:null,renewal_at:null};
 const next={...before,expiration_at:'2090-12-19T21:58:41.000Z'};
 const run=(id=customer,panel=1261888,expected=before,proposed=next)=>db.query('select public.ks_crm_manual_adjustment($1::uuid,$2::bigint,$3::uuid,$4::jsonb,$5::jsonb,$6::text) as result',[id,panel,actor,JSON.stringify(expected),JSON.stringify(proposed),'Verified provider expiration']);
 await db.exec('set role authenticated');await assert.rejects(run());await db.exec('reset role; set role service_role');
 await assert.rejects(run(protectedId,3363337));
 const trial={...before,package_name:'Trial · 36 hours'};
 await assert.rejects(run(trialId,3382750,trial,{...trial,monthly_price:10}));
 await assert.rejects(run(customer,1261888,before,{...next,account_status:'expired'}));
 const result=await run();assert.equal(result.rows[0].result.customerId,customer);
 await assert.rejects(run());
 await db.exec('reset role');
 const saved=(await db.query('select expiration_at,iptv_password,connections_allowed from public.iptv_customers where id=$1',[customer])).rows[0];
 assert.equal(new Date(saved.expiration_at).toISOString(),next.expiration_at);assert.equal(saved.iptv_password,'fixture-secret');assert.equal(saved.connections_allowed,1);
 const history=(await db.query('select details from public.iptv_customer_activity')).rows;assert.equal(history.length,1);assert.equal(JSON.parse(history[0].details).actor,actor);
 assert.equal((await db.query('select count(*)::int as n from public.iptv_payments')).rows[0].n,0);
 console.log('PASS: disposable SQL role boundary, protected test, protected trial billing, inconsistent state, stale write, exact correction, preserved credential and atomic audit.');
}finally{await db.close();}
