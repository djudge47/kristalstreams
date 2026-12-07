-- Reuse only the verified reseller ID and package names for a single bulk review.
-- Existing review ledger stays private. No customer, payment or provider changes.
alter table public.ks_crm_service_sync_batches
  add column if not exists provider_context jsonb;

create or replace function public.ks_crm_service_sync_context(
  p_batch uuid,p_actor uuid,p_action text,p_lease uuid,p_context jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare b record; c jsonb; t timestamptz := clock_timestamp();
begin
  select state,expires_at,provider_context into b
    from public.ks_crm_service_sync_batches where id=p_batch and actor_id=p_actor for update;
  if not found then raise exception 'sync_batch_not_found'; end if;
  if b.state<>'reviewing' or t>=b.expires_at then raise exception 'sync_review_expired'; end if;
  c:=b.provider_context;
  if p_action='claim' then
    if c->>'state'='ready' then return c; end if;
    if c->>'state' in ('loading','paused') and (c->>'until')::timestamptz>t then
      return jsonb_build_object('state','paused');
    end if;
    if p_lease is null then raise exception 'invalid_sync_context'; end if;
    update public.ks_crm_service_sync_batches set provider_context=jsonb_build_object(
      'state','loading','lease',p_lease,'until',t+interval '90 seconds') where id=p_batch;
    return jsonb_build_object('state','claimed');
  end if;
  if c->>'state' is distinct from 'loading' or c->>'lease' is distinct from p_lease::text
    or (c->>'until')::timestamptz<=t then raise exception 'invalid_sync_context'; end if;
  if p_action='pause' then
    update public.ks_crm_service_sync_batches set provider_context=jsonb_build_object(
      'state','paused','until',t+interval '5 minutes') where id=p_batch;
    return jsonb_build_object('state','paused');
  end if;
  if p_action<>'store' or p_context is null or jsonb_typeof(p_context)<>'object'
    or not p_context ?& array['accountId','packages']
    or (select count(*) from jsonb_object_keys(p_context))<>2
    or coalesce(p_context->>'accountId','') !~ '^[1-9][0-9]{0,14}$'
    or jsonb_typeof(p_context->'packages')<>'array'
    or pg_column_size(p_context)>50000 then raise exception 'invalid_sync_context'; end if;
  if jsonb_array_length(p_context->'packages') not between 1 and 128 then raise exception 'invalid_sync_context'; end if;
  if exists(select 1 from jsonb_array_elements(p_context->'packages') x
    where jsonb_typeof(x)<>'object' or not x ?& array['id','name']
    or (select count(*) from jsonb_object_keys(x))<>2
    or coalesce(x->>'id','') !~ '^[1-9][0-9]{0,11}$'
    or jsonb_typeof(x->'name')<>'string' or length(btrim(x->>'name')) not between 1 and 160)
    or (select count(distinct x->>'id') from jsonb_array_elements(p_context->'packages') x)
      <>jsonb_array_length(p_context->'packages') then raise exception 'invalid_sync_context'; end if;
  c:=jsonb_build_object('state','ready','context',p_context);
  update public.ks_crm_service_sync_batches set provider_context=c where id=p_batch;
  return c;
end; $$;
revoke all on function public.ks_crm_service_sync_context(uuid,uuid,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ks_crm_service_sync_context(uuid,uuid,text,uuid,jsonb) to service_role;
