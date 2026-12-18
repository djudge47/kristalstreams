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
const readSource=async name=>{
 const raw=await readFile(new URL('../sql/'+name,import.meta.url),'utf8');
 if(createHash('sha256').update(raw).digest('hex')!==sourceHashes[name])throw Error('reviewed source changed: '+name);
 // Exact reviewed source hash required before transformations. Keep every
 // function body as-is except the fixture-only wrapper and activation DDL.
 const body=raw.replace(/^[\s\S]*?\nbegin;\ndo \$\$begin[\s\S]*?\nend\$\$;\n/,'').replace(/\ncommit;\s*$/,'');
 if(body===raw||body.includes('disposable_fixture_required'))throw Error('unexpected fixture header');
 return body.split('\n').filter(line=>!/^grant\s/i.test(line)&&!/^create role ks_paid_choice_fixture_reader/i.test(line)&&!/^alter function .* owner to ks_paid_choice_fixture_reader/i.test(line)&&!/^revoke create .*ks_paid_choice_fixture_reader/i.test(line)).join('\n');
};
function header({fixtureGuardHash}={}){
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
 if encode(sha256(convert_to(pg_get_functiondef('public.ks_guard_live_provisioning_attempt()'::regprocedure),'UTF8')),'hex')<>'${hash}'
 then raise exception 'locked_release_guard_mismatch';end if;
 if exists(select 1 from pg_trigger where tgrelid='public.ks_live_provisioning_attempts'::regclass and tgname='ks_paid_choice_activation_version')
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
 if exists(select 1 from pg_namespace n cross join lateral aclexplode(coalesce(n.nspacl,acldefault('n',n.nspowner))) a where n.nspname='ks_paid_choice_private' and a.grantee<>n.nspowner)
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
if(process.argv[1]===fileURLToPath(import.meta.url)){
 const mode=process.argv[2];
 if(!['install','rollback'].includes(mode))throw Error('use install or rollback; emits SQL only');
 process.stdout.write(mode==='install'?await assemblePaidChoiceLockedRelease():assemblePaidChoiceLockedRollback());
}
