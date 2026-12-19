// Deterministic SQL assembly only. No connection, migration runner or live write.
// The release version pins the observed production baseline; rehearsal may use
// its own exact guard digest only with the disposable native-cluster marker.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const productionGuardHash = 'b5e8e74fd4c8ce337981c9c40259296ca73005dfabb1dc0cfbe5433161caf634';
const sourceHashes = {
 'ks-paid-choice-native-candidate.sql':'0ebc2f4c613f480f2f28a7196470fa002196323fcdf5ae43263f5af6288b6da2',
 'ks-paid-choice-activation-native-candidate.sql':'b1368ce7cef441fb4596716b7c50d129fbfa4ad846189a9fa0cfafd1ca147c9d'
};
const publicNames = "'ks_reserve_public_new_checkout_with_choice','ks_bind_public_new_checkout_with_choice','ks_read_verified_paid_choice_login'";
const publicSignatures = [
 'public.ks_reserve_public_new_checkout_with_choice(uuid,uuid,text,integer,text,text,text,text,text,text,bigint,bigint,timestamptz,text,jsonb)',
 'public.ks_bind_public_new_checkout_with_choice(uuid,uuid,text,text,uuid)',
 'public.ks_read_verified_paid_choice_login(uuid,text,text,integer,text,integer,boolean)'
];
const privateSignatures = [
 'ks_paid_choice_private.reserve_activation(uuid,jsonb,uuid,uuid,text,text)',
 'ks_paid_choice_private.load_activation(uuid,uuid,uuid)',
 'ks_paid_choice_private.activation_version_for_claim(uuid)',
 'ks_paid_choice_private.ks_read_paid_checkout_choice_for_fulfillment(uuid,uuid,text,text,text)',
 'ks_paid_choice_private.guard_activation_version()','ks_paid_choice_private.guard_change()',
 'ks_paid_choice_private.order_digest(text,integer,integer,integer)','ks_paid_choice_private.envelope_valid(jsonb)'
];
const actors = "'anon','authenticated','service_role','authenticator','ks_auto_order_worker','ks_live_order_worker','ks_saved_order_worker'";
const privateObjects = "(n.nspname='ks_paid_choice_private' or (n.nspname='public' and p.proname in ("+publicNames+")))";
const oldClause="or new.login_envelope->>''version'' is distinct from ''1''";
const newClause="or (new.login_envelope->>''version'' is distinct from ''1'' and new.login_envelope->>''version'' is distinct from ''2'')";
const readSource=async name=>{
 const raw=await readFile(new URL('../sql/'+name,import.meta.url),'utf8');
 if(createHash('sha256').update(raw).digest('hex')!==sourceHashes[name])throw Error('reviewed source changed: '+name);
 // Exact reviewed source hash required before transformations. Keep every
 // function body as-is except the fixture-only wrapper and activation DDL.
 const body=raw.replace(/^[\s\S]*?\nbegin;\ndo \$\$begin[\s\S]*?\nend\$\$;\n/,'').replace(/\ncommit;\s*$/,'');
 if(body===raw||body.includes('disposable_fixture_required'))throw Error('unexpected fixture header');
 return body.split('\n').filter(line=>!/^grant\s/i.test(line)&&!/^create role ks_paid_choice_fixture_reader/i.test(line)&&!/^alter function .* owner to ks_paid_choice_fixture_reader/i.test(line)&&!/^revoke create .*ks_paid_choice_fixture_reader/i.test(line)).join('\n');
};
const literal=s=>"'"+s.replaceAll("'","''")+"'";
function header({fixtureGuardHash,active=false}={}){
 const fixture=fixtureGuardHash!==undefined,hash=fixture?fixtureGuardHash:productionGuardHash;
 if(!/^[a-f0-9]{64}$/.test(hash))throw Error('invalid guard hash');
 return `-- LOCKED PAID CHOICE RELEASE CANDIDATE: review only, never auto-execute.
-- No new role, no enabled feature, no existing trigger/function replacement.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
set local search_path=pg_catalog;
do $$begin
 if session_user<>'postgres' or current_user<>'postgres'
 or not exists(select 1 from pg_roles where rolname='postgres' and not rolsuper and rolcreaterole and rolbypassrls)
 or current_setting('server_version_num')::int<>150014
 then raise exception 'locked_release_role_or_version_mismatch';end if;
 ${fixture?"if current_setting('ks.paid_choice_disposable_ack',true) is distinct from 'synthetic-paid-choice-native-v1' or current_setting('listen_addresses')<>'127.0.0.1' or current_database()<>'postgres' then raise exception 'disposable_fixture_required';end if;":""}
 if encode(sha256(convert_to(${active?`replace(pg_get_functiondef('public.ks_guard_live_provisioning_attempt()'::regprocedure),${literal(newClause.replaceAll("''","'"))},${literal(oldClause.replaceAll("''","'"))})`:"pg_get_functiondef('public.ks_guard_live_provisioning_attempt()'::regprocedure)"},'UTF8')),'hex')<>'${hash}'
 then raise exception 'locked_release_guard_mismatch';end if;
 if ${active?'not ':''}exists(select 1 from pg_trigger where tgrelid='public.ks_live_provisioning_attempts'::regclass and tgname='ks_paid_choice_activation_version')
 then raise exception 'locked_release_already_activated';end if;
end$$;
-- Freeze admission/dispatch writes for the short transaction; never change
-- control values, and fail fast instead of waiting on an active transaction.
lock table ks_auto_execution_gateway.control,ks_auto_execution_gateway.dispatch_policy,
 ks_live_execution_gateway.execution_control,public.ks_live_checkout_control,
 public.ks_live_checkout_requests,public.ks_payment_receipts,public.ks_setup_purchase_intents,
 public.ks_setup_order_queue,ks_auto_execution_gateway.claims,ks_auto_execution_gateway.dispatch_ledger,
 ks_auto_execution_gateway.public_checkout_holds,ks_auto_execution_gateway.public_checkout_releases,
 public.ks_live_provisioning_attempts,public.ks_live_reseller_dispatches in share row exclusive mode;
do $$begin
 if not exists(select 1 from ks_auto_execution_gateway.control where singleton and enabled is false)
 or not exists(select 1 from public.ks_live_checkout_control where singleton and enabled is false)
 or not exists(select 1 from ks_live_execution_gateway.execution_control where singleton and enabled is false)
 or exists(select 1 from ks_auto_execution_gateway.dispatch_policy where enabled or public_checkout_enabled)
 then raise exception 'locked_release_controls_must_be_off';end if;
 if exists(select 1 from public.ks_live_provisioning_attempts where state is distinct from 'credentials_ready' or login_envelope->'version' is distinct from '1'::jsonb)
 or exists(select 1 from public.ks_live_reseller_dispatches)
 or exists(select 1 from public.ks_setup_order_queue where livemode and fulfillment_status='awaiting_activation')
 or exists(select 1 from ks_auto_execution_gateway.claims c where not exists(select 1 from public.ks_live_provisioning_attempts a where (a.checkout_session_id,a.payment_intent_id,a.user_id)=(c.checkout_session_id,c.payment_intent_id,c.owner_id)))
 or exists(select 1 from public.ks_live_checkout_requests r where r.checkout_session_id is null or (
   not exists(select 1 from public.ks_payment_receipts p where p.checkout_session_id=r.checkout_session_id)
   and not exists(select 1 from ks_auto_execution_gateway.public_checkout_releases x where (x.user_id,x.request_id,x.checkout_session_id)=(r.user_id,r.request_id,r.checkout_session_id))))
 or exists(select 1 from ks_auto_execution_gateway.public_checkout_holds h join public.ks_live_checkout_requests r using(user_id,request_id)
   where not exists(select 1 from ks_auto_execution_gateway.public_checkout_releases x where (x.user_id,x.request_id,x.checkout_session_id)=(h.user_id,h.request_id,r.checkout_session_id))
   and not exists(select 1 from ks_auto_execution_gateway.claims c join ks_auto_execution_gateway.dispatch_ledger l using(claim_id) join public.ks_live_provisioning_attempts a using(attempt_id)
     where c.checkout_session_id=r.checkout_session_id and a.checkout_session_id=r.checkout_session_id and a.state='credentials_ready'))
 then raise exception 'locked_release_unsettled_orders';end if;
end$$;
`;
}
function lockedAssertions(){
 return `
do $$begin
 if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='ks_paid_choice_private' and c.relkind='r' and c.relrowsecurity and c.relowner='postgres'::regrole)<>2
 or (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where ${privateObjects} and p.proowner='postgres'::regrole)<>11
 or exists(select 1 from ks_paid_choice_private.reservations)
 or exists(select 1 from ks_paid_choice_private.activation_bindings)
 then raise exception 'locked_release_inventory_or_data_mismatch';end if;
 if exists(select 1 from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='ks_paid_choice_private' and a.attacl is not null and cardinality(a.attacl)>0)
 or exists(select 1 from pg_namespace n cross join lateral aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a where n.nspname='ks_paid_choice_private' and a.grantee<>n.nspowner)
 or exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a where n.nspname='ks_paid_choice_private' and c.relkind='r' and a.grantee<>c.relowner)
 or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where ${privateObjects} and a.grantee<>p.proowner)
 then raise exception 'locked_release_unexpected_acl';end if;
 if exists(select 1 from pg_roles r where r.rolname in (${actors}) and (
   has_schema_privilege(r.oid,'ks_paid_choice_private','USAGE,CREATE')
   or exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='ks_paid_choice_private' and c.relkind='r' and has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER'))
   or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where ${privateObjects} and has_function_privilege(r.oid,p.oid,'EXECUTE'))))
 then raise exception 'locked_release_actor_has_access';end if;
end$$;
`;
}
export async function assemblePaidChoiceLockedRelease(options={}){
 const start=header(options);
 const base=(await readSource('ks-paid-choice-native-candidate.sql')).replace(/-- Only the existing direct worker login may call a private receipt-gated[\s\S]*?-- a separately reviewed role-install script is required \(not this fixture\)\./,'-- Locked: original receipt and worker identity checks retained; postgres owns\n-- this routine, no execution grant until separately reviewed activation.').replace('-- Grant CREATE to allow transfer of ownership, then remove it immediately.','-- No role creation or ownership transfer in the locked release.');
 let activation=await readSource('ks-paid-choice-activation-native-candidate.sql');
 // Do not change *any* existing trigger or routine at locked install time.
 activation=activation.replace(/-- The reviewed existing guard is retained verbatim except for accepting[\s\S]*?-- immutable choice binding. Fail if the baseline does not have the exact guard\./,'-- Existing v1 guard remains exactly unchanged during locked installation.').replace(/do \$\$\ndeclare original text;[\s\S]*?\nend\$\$;\n/,'').replace(/^create trigger ks_paid_choice_activation_version .*;\n/m,'');
 if(activation.includes('declare original text;')||activation.includes('create trigger ks_paid_choice_activation_version'))throw Error('unsafe activation DDL');
 return start+`
do $$begin
 if to_regnamespace('ks_paid_choice_private') is not null or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in (${publicNames}))
 then raise exception 'locked_release_requires_clean_objects';end if;
end$$;
`+base+'\n'+activation+`
-- Supabase may have role-specific default privileges. Revoke every
-- non-owner ACL from *only* objects created in this transaction. Never change
-- global defaults or grants on existing public objects.
do $$declare g record;begin
 for g in
  select distinct 'schema' as kind,quote_ident(n.nspname) as object,a.grantee
  from pg_namespace n cross join lateral aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a where n.nspname='ks_paid_choice_private' and a.grantee<>n.nspowner
  union
  select distinct 'table',format('%I.%I',n.nspname,c.relname),a.grantee
  from pg_class c join pg_namespace n on n.oid=c.relnamespace cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a where n.nspname='ks_paid_choice_private' and c.relkind='r' and a.grantee<>c.relowner
  union
  select distinct 'function',p.oid::regprocedure::text,a.grantee
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where ${privateObjects} and a.grantee<>p.proowner
 loop
  execute format('revoke all privileges on %s %s from %s',g.kind,g.object,case when g.grantee=0 then 'public' else quote_ident(pg_get_userbyid(g.grantee)) end);
 end loop;
end$$;
`+lockedAssertions()+'commit;\n';
}
export function assemblePaidChoiceLockedRollback(options={}){
 return header(options)+`
-- Abort if anything has been admitted or manually granted access.
lock table ks_paid_choice_private.activation_bindings,ks_paid_choice_private.reservations in access exclusive mode;
`+lockedAssertions()+
 publicSignatures.map(s=>'drop function '+s+' restrict;').join('\n')+'\n'+
 'drop table ks_paid_choice_private.activation_bindings restrict;\ndrop table ks_paid_choice_private.reservations restrict;\n'+
 privateSignatures.map(s=>'drop function '+s+' restrict;').join('\n')+
 '\ndrop schema ks_paid_choice_private restrict;\ncommit;\n';
}

// Activation is deliberately a separate offline SQL emitter. All IDs must be
// sourced from the actual provider by an operator; the compiler has no defaults.
const bouquetNames=['USA Channels','Movies English','Series English'];
function mappingJson(map){
 if(!map||typeof map!=='object'||Array.isArray(map)||Object.keys(map).length!==3||bouquetNames.some(n=>!Object.hasOwn(map,n)||!Number.isInteger(map[n])||map[n]<1||map[n]>2147483647)||new Set(Object.values(map)).size!==3)throw Error('verified_named_bouquet_mapping_required');
 return JSON.stringify(Object.fromEntries(bouquetNames.map(n=>[n,map[n]])));
}
async function releaseMapping(options){
 const mapping=mappingJson(options.bouquets);
 if(options.fixtureGuardHash===undefined){
  const approved=mappingJson(JSON.parse(await readFile(new URL('../config/ks-paid-choice-approved-bouquets.json',import.meta.url),'utf8')));
  if(mapping!==approved)throw Error('reviewed_production_bouquet_mapping_mismatch');
 }
 return mapping;
}
const activeGuardSource=async (mapping)=>{
 const raw=await readSource('ks-paid-choice-activation-native-candidate.sql');
 const original=raw.match(/create function ks_paid_choice_private\.guard_activation_version\(\)[\s\S]*?\nend\$\$;/)?.[0];
 if(!original)throw Error('unexpected_guard_source');
 if(!mapping)return original;
 const ids=Object.values(JSON.parse(mapping)).sort((a,b)=>a-b).join(',');
 return original.replace('select * into b from ks_paid_choice_private.activation_bindings where attempt_id=new.attempt_id;',`if new.bouquet_ids is distinct from array[${ids}]::integer[] then raise exception 'paid_choice_bouquet_policy_mismatch';end if;
 select * into b from ks_paid_choice_private.activation_bindings where attempt_id=new.attempt_id;`);
};
const grantStatements=[
 ['usage','schema','ks_paid_choice_private','service_role,ks_auto_order_worker'],
 ['select,insert','table','ks_paid_choice_private.reservations','service_role'],
 ['update(checkout_session_id)','table','ks_paid_choice_private.reservations','service_role'],
 ['execute','function',privateSignatures.slice(5).join(','),'service_role'],
 ['execute','function',publicSignatures.join(','),'service_role'],
 ['execute','function',privateSignatures.slice(0,4).join(','),'ks_auto_order_worker']
];
const grants=grant=>grantStatements.map(([priv,kind,obj,roles])=>`${grant?'grant':'revoke'} ${priv} on ${kind} ${obj} ${grant?'to':'from'} ${roles};`).join('\n');
const holdPrivate='lock table ks_paid_choice_private.activation_bindings,ks_paid_choice_private.reservations in access exclusive mode;\n';
const bodyHash=source=>createHash('sha256').update(source.split('as $$')[1].split('$$;')[0]).digest('hex');
async function assertBodies(activeMapping=null){
 const raw=(await readSource('ks-paid-choice-native-candidate.sql'))+'\n'+(await readSource('ks-paid-choice-activation-native-candidate.sql'));
 const bodies=[...raw.matchAll(/create function ((?:public|ks_paid_choice_private)\.[a-z_]+)\([\s\S]*?\bas \$\$([\s\S]*?)\$\$;/g)];
 if(bodies.length!==11)throw Error('unexpected reviewed routine inventory');
 const checks=bodies.map(m=>{
  const [schema,name]=m[1].split('.');
  const hash=m[1]==='ks_paid_choice_private.guard_activation_version'&&activeMapping
   ?null:createHash('sha256').update(m[2]).digest('hex');
  return {schema,name,hash};
 });
 if(activeMapping)for(const c of checks)if(c.hash===null)c.hash=bodyHash(await activeGuardSource(activeMapping));
 return `do $$begin
 if exists(select 1 from (values ${checks.map(c=>`('${c.schema}','${c.name}','${c.hash}')`).join(',')}) as expected(schema_name,routine_name,hash)
 where (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=expected.schema_name and p.proname=expected.routine_name and p.proowner='postgres'::regrole and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=expected.hash and p.proconfig=array['search_path=""'])<>1)
 then raise exception 'activation_reviewed_routine_mismatch';end if;
end$$;\n`;
}
const replaceV1Guard=activate=>`do $$declare original text; from_clause constant text:=${literal((activate?oldClause:newClause).replaceAll("''","'"))}; to_clause constant text:=${literal((activate?newClause:oldClause).replaceAll("''","'"))};begin
 select pg_get_functiondef('public.ks_guard_live_provisioning_attempt()'::regprocedure) into original;
 if (length(original)-length(replace(original,from_clause,'')))<>length(from_clause) then raise exception 'unexpected_attempt_guard_baseline';end if;
 execute replace(original,from_clause,to_clause);
end$$;\n`;
export async function assemblePaidChoiceActivation(options={}){
 const mapping=await releaseMapping(options),guard=await activeGuardSource(mapping);
 return header(options)+holdPrivate+lockedAssertions()+await assertBodies()+
 `do $$begin
 if obj_description('ks_paid_choice_private'::regnamespace,'pg_namespace') is not null then raise exception 'activation_policy_already_present';end if;
end$$;
comment on schema ks_paid_choice_private is ${literal(mapping)};
`+guard.replace('create function','create or replace function')+'\n'+replaceV1Guard(true)+
 'create trigger ks_paid_choice_activation_version before insert on public.ks_live_provisioning_attempts for each row execute function ks_paid_choice_private.guard_activation_version();\n'+grants(true)+'\n'+
 await assertBodies(mapping)+'commit;\n';
}
export async function assemblePaidChoiceActivationRollback(options={}){
 const mapping=await releaseMapping(options);
 // Any v2 reservation, even unbound, makes rollback unsafe.
 return header({...options,active:true})+holdPrivate+await assertBodies(mapping)+`do $$begin
 if obj_description('ks_paid_choice_private'::regnamespace,'pg_namespace') is distinct from ${literal(mapping)}
 or exists(select 1 from ks_paid_choice_private.reservations) or exists(select 1 from ks_paid_choice_private.activation_bindings)
 then raise exception 'activation_rollback_not_empty_or_policy_changed';end if;
 if not exists(select 1 from pg_trigger where tgrelid='public.ks_live_provisioning_attempts'::regclass and tgname='ks_paid_choice_activation_version' and tgfoid='ks_paid_choice_private.guard_activation_version()'::regprocedure and tgtype=7 and tgenabled='O')
 then raise exception 'activation_rollback_trigger_changed';end if;
end$$;\n`+
 grants(false)+'\n'+
 'drop trigger ks_paid_choice_activation_version on public.ks_live_provisioning_attempts restrict;\n'+replaceV1Guard(false)+
 (await activeGuardSource(null)).replace('create function','create or replace function')+'\ncomment on schema ks_paid_choice_private is null;\n'+
 lockedAssertions()+await assertBodies()+`do $$begin
 if encode(sha256(convert_to(pg_get_functiondef('public.ks_guard_live_provisioning_attempt()'::regprocedure),'UTF8')),'hex')<>'${options.fixtureGuardHash??productionGuardHash}' then raise exception 'activation_rollback_guard_mismatch';end if;
end$$;\ncommit;\n`;
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 const mode=process.argv[2];
 if(!['install','rollback','activate','deactivate'].includes(mode))throw Error('use install, rollback, activate or deactivate; emits SQL only');
 if(['activate','deactivate'].includes(mode)){
  if(process.argv.length!==4)throw Error('explicit verified provider mapping JSON file required');
  const bouquets=JSON.parse(await readFile(process.argv[3],'utf8'));
  process.stdout.write(await (mode==='activate'?assemblePaidChoiceActivation:assemblePaidChoiceActivationRollback)({bouquets}));
 }else process.stdout.write(mode==='install'?await assemblePaidChoiceLockedRelease():assemblePaidChoiceLockedRollback());
}
