-- Isolated CRM programming draft; no customer, renewal, payment or provider mutations.
-- Keep automatic assignment entirely outside this schema until independently approved.
create function ks_private.valid_programming_selection(p_selected text[], p_additional text[])
returns boolean language sql immutable security invoker set search_path = ''
as $$
  select coalesce(
    cardinality(p_selected) between 1 and 200
    and cardinality(p_additional) between 0 and 197
    and array_ndims(p_selected) = 1
    and (cardinality(p_additional) = 0 or array_ndims(p_additional) = 1)
    and array_position(p_selected, null::text) is null
    and array_position(p_additional, null::text) is null
    and not exists (
      select 1 from unnest(p_selected || p_additional) as item(name)
      where char_length(name) not between 1 and 100
        or name ~ '^[[:space:]]|[[:space:]]$|[[:cntrl:]]'
    )
    and (select count(*) from unnest(p_selected)) =
        (select count(distinct lower(name)) from unnest(p_selected) as item(name))
    and (select count(*) from unnest(array['USA Channels','Movies English','Series English']::text[] || p_additional)) =
        (select count(distinct lower(name)) from unnest(array['USA Channels','Movies English','Series English']::text[] || p_additional) as item(name))
    and p_selected <@ (array['USA Channels','Movies English','Series English']::text[] || p_additional),
    false
  );
$$;
revoke all on function ks_private.valid_programming_selection(text[],text[]) from public, anon, authenticated, service_role;
grant execute on function ks_private.valid_programming_selection(text[],text[]) to authenticated;

create table public.ks_crm_programming_config (
  id smallint primary key check (id = 1),
  revision integer not null default 1 check (revision > 0),
  selected text[] not null,
  additional text[] not null default array[]::text[],
  updated_at timestamptz not null default now(),
  constraint ks_crm_programming_config_valid
    check (ks_private.valid_programming_selection(selected, additional))
);
comment on table public.ks_crm_programming_config is 'Administrator review draft only. Not a source of provisioning authority. No provider identifiers or customer records.';
alter table public.ks_crm_programming_config enable row level security;
revoke all on public.ks_crm_programming_config from public, anon, authenticated, service_role;
grant select on public.ks_crm_programming_config to authenticated;
grant update(selected, additional) on public.ks_crm_programming_config to authenticated;
create policy ks_programming_admin_read on public.ks_crm_programming_config for select to authenticated
  using ((select ks_private.is_crm_admin()));
create policy ks_programming_admin_update on public.ks_crm_programming_config for update to authenticated
  using ((select ks_private.is_crm_admin()))
  with check ((select ks_private.is_crm_admin()));

create function ks_private.bump_programming_revision()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function ks_private.bump_programming_revision() from public, anon, authenticated, service_role;
create trigger ks_programming_revision before update on public.ks_crm_programming_config
  for each row execute function ks_private.bump_programming_revision();

insert into public.ks_crm_programming_config (id,selected)
values (1,array['USA Channels','Movies English','Series English']::text[]);

