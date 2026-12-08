create table public.slides (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 1 and 200),
  subtitle text not null default '' check (length(subtitle) <= 1000),
  image_url text not null default '' check (length(image_url) <= 2048 and (image_url = '' or image_url ~ '^https://')),
  link text not null default '' check (length(link) <= 2048 and (link = '' or link ~ '^https://' or link ~ '^/[^/]')),
  order_num integer not null default 0,
  is_active boolean not null default true
);

alter table public.slides enable row level security;
revoke all on public.slides from public, anon, authenticated;
grant select, delete on public.slides to authenticated;
grant insert (title, subtitle, image_url, link, order_num, is_active),
      update (title, subtitle, image_url, link, order_num, is_active)
  on public.slides to authenticated;
create policy ks_admin_slides on public.slides for all to authenticated
  using ((select ks_private.is_crm_admin()))
  with check ((select ks_private.is_crm_admin()));
