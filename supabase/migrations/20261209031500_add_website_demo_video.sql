create table public.website_demo_video (
  id integer primary key check (id = 1),
  object_path text check (object_path ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]mp4$')
);

insert into public.website_demo_video (id) values (1);

alter table public.website_demo_video enable row level security;
revoke all on public.website_demo_video from public, anon, authenticated;
grant select on public.website_demo_video to anon, authenticated;
grant update (object_path) on public.website_demo_video to authenticated;

create policy website_demo_video_read on public.website_demo_video
  for select to anon, authenticated using (id = 1);
create policy website_demo_video_update on public.website_demo_video
  for update to authenticated
  using (id = 1 and (select ks_private.is_crm_admin()))
  with check (
    id = 1 and (select ks_private.is_crm_admin())
    and object_path is not null
    and exists (
      select 1 from storage.objects o
      where o.bucket_id = 'website-demo-video' and o.name = object_path
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('website-demo-video', 'website-demo-video', true, 26214400, array['video/mp4']);

create policy website_demo_video_upload on storage.objects for insert to authenticated
  with check (
    bucket_id = 'website-demo-video'
    and name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]mp4$'
    and (select ks_private.is_crm_admin())
  );
create policy website_demo_video_admin_read on storage.objects for select to authenticated
  using (bucket_id = 'website-demo-video' and (select ks_private.is_crm_admin()));
create policy website_demo_video_remove_inactive on storage.objects for delete to authenticated
  using (
    bucket_id = 'website-demo-video'
    and (select ks_private.is_crm_admin())
    and not exists (select 1 from public.website_demo_video d where d.object_path = name)
  );
