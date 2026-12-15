// Source-only rollback for the locked installation, never for a release with
// an actual admitted order. Emits SQL; no database connection or execution.
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
const names=['claim_next','read_policy','begin_claim','invoke_claim','notify_claim'];
export async function baselineDefinitions(){
 return Promise.all(names.map(name=>readFile(new URL('../sql/baseline-'+name+'.sql',import.meta.url),'utf8')));
}
export async function assembleLockedRollback(){
 const defs=await baselineDefinitions();
 const baseline=defs.map((s,i)=>'-- '+names[i]+' SHA256 '+createHash('sha256').update(s).digest('hex')+'\n'+s.trimEnd()+';').join('\n\n');
 return `begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
-- Stop if this is not the never-activated, no-order installation.
lock table ks_auto_execution_gateway.control,ks_auto_execution_gateway.dispatch_policy,
 ks_auto_execution_gateway.public_checkout_holds,ks_auto_execution_gateway.public_checkout_releases in access exclusive mode;
do $$begin
 if exists(select 1 from ks_auto_execution_gateway.control where enabled)
 or exists(select 1 from ks_auto_execution_gateway.dispatch_policy where enabled or public_checkout_enabled or scope<>'designated_bronze_v1')
 or exists(select 1 from public.ks_live_checkout_control where enabled)
 or exists(select 1 from ks_auto_execution_gateway.public_checkout_holds)
 or exists(select 1 from ks_auto_execution_gateway.public_checkout_releases)
 or exists(select 1 from public.ks_live_provisioning_attempts where state<>'credentials_ready')
 or exists(select 1 from public.ks_setup_order_queue where livemode and fulfillment_status='awaiting_activation')
 then raise exception 'rollback_refused_active_or_admitted_work';end if;
end$$;
revoke usage on schema ks_auto_execution_gateway from ks_auto_order_worker;
revoke execute on all functions in schema ks_auto_execution_gateway from ks_auto_order_worker;
revoke execute on function public.ks_find_live_login_reference(uuid),public.ks_read_verified_live_login(uuid,text,text,integer,text,integer,boolean) from service_role;
${baseline}
drop function public.ks_reserve_public_new_checkout(uuid,uuid,text,integer,text,text,text,text,text,text,bigint,bigint,timestamptz),
 public.ks_bind_public_new_checkout(uuid,uuid,text),
 public.ks_public_checkout_recovery_candidates(uuid,uuid),
 public.ks_release_expired_public_checkout(uuid,uuid,text,timestamptz),
 ks_auto_execution_gateway.has_public_checkout_hold(text),
 ks_auto_execution_gateway.public_catalog_order(text),
 ks_auto_execution_gateway.public_catalog_package(text,uuid,text,integer),
 ks_auto_execution_gateway.public_catalog_budget(text,uuid,uuid),
 ks_auto_execution_gateway.assert_public_new_owner(uuid,uuid,text);
drop table ks_auto_execution_gateway.public_checkout_releases,ks_auto_execution_gateway.public_checkout_holds;
alter table ks_auto_execution_gateway.dispatch_policy drop constraint ks_public_scope_values,drop constraint ks_public_policy_cap,drop column public_checkout_enabled,drop column scope;
commit;
`;
}
if(process.argv[1]===fileURLToPath(import.meta.url))process.stdout.write(await assembleLockedRollback());
