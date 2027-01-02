-- Signage setup. Run once in Supabase → SQL Editor.
-- 1) Change the email below to YOUR admin email.
create table if not exists public.admins (email text primary key);
insert into public.admins(email) values ('you@example.com') on conflict do nothing;
-- who may add and remove users from the admin app (needs supabase/functions/admin-users deployed)
alter table public.admins add column if not exists can_manage_users boolean not null default false;
update public.admins set can_manage_users = true where email = 'you@example.com';

create table if not exists public.screens (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  orientation text not null default 'landscape' check (orientation in ('landscape','portrait')),
  rotation int not null default 0 check (rotation in (0,90,270)),
  reload_token bigint not null default 0,
  created_at timestamptz not null default now()
);
create unique index if not exists screens_name_key on public.screens (lower(name));

create table if not exists public.media (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  type text not null check (type in ('image','video')),
  path text not null,
  url text not null,
  width int, height int, size bigint,
  created_at timestamptz not null default now()
);

create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  screen_id uuid not null references public.screens(id) on delete cascade,
  media_id uuid not null references public.media(id) on delete cascade,
  position int not null default 0,
  duration int not null default 10 check (duration between 3 and 3600),
  fit text not null default 'cover' check (fit in ('cover','contain')),
  sound boolean not null default false,
  enabled boolean not null default true,
  start_at timestamptz,
  end_at timestamptz,
  days int[] not null default '{0,1,2,3,4,5,6}',
  time_from text,
  time_to text
);

create table if not exists public.heartbeats (
  screen_id uuid primary key references public.screens(id) on delete cascade,
  last_seen timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where lower(email) = lower(auth.jwt() ->> 'email'));
$$;

create or replace function public.screen_heartbeat(p_screen uuid) returns void
language sql security definer set search_path = public as $$
  insert into heartbeats(screen_id, last_seen)
  select id, now() from screens where id = p_screen
  on conflict (screen_id) do update set last_seen = now();
$$;

alter table public.admins enable row level security;
alter table public.screens enable row level security;
alter table public.media enable row level security;
alter table public.items enable row level security;
alter table public.heartbeats enable row level security;

grant usage on schema public to anon, authenticated;
grant select on public.screens, public.media, public.items to anon, authenticated;
grant insert, update, delete on public.screens, public.media, public.items to authenticated;
grant select on public.heartbeats to authenticated;
grant execute on function public.screen_heartbeat(uuid) to anon, authenticated;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- library folders (admin only)
create table if not exists public.folders (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists folders_name_key on public.folders (lower(name));
alter table public.media add column if not exists folder_id uuid references public.folders(id) on delete set null;
alter table public.folders enable row level security;
revoke all on public.folders from anon;
grant select, insert, update, delete on public.folders to authenticated;
drop policy if exists admin_write on public.folders;
create policy admin_write on public.folders for all to authenticated using (public.is_admin()) with check (public.is_admin());
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='folders') then
    alter publication supabase_realtime add table public.folders;
  end if;
end $$;

-- when a file stopped being on any playlist (null while in use), for auto-delete
alter table public.media add column if not exists unused_since timestamptz default now();
update public.media m set unused_since = null where exists (select 1 from public.items i where i.media_id = m.id);
create or replace function public.track_media_use() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op <> 'DELETE' then
    update media set unused_since = null where id = new.media_id and unused_since is not null;
  end if;
  if tg_op <> 'INSERT' then
    update media set unused_since = now() where id = old.media_id and unused_since is null
      and not exists (select 1 from items where media_id = old.media_id);
  end if;
  return null;
end $$;
revoke execute on function public.track_media_use() from public, anon, authenticated;
drop trigger if exists items_track_media_use on public.items;
create trigger items_track_media_use after insert or update of media_id or delete on public.items
  for each row execute function public.track_media_use();

do $$ declare t text; begin
  foreach t in array array['screens','media','items'] loop
    execute format('drop policy if exists read_all on public.%I', t);
    execute format('create policy read_all on public.%I for select to anon, authenticated using (true)', t);
    execute format('drop policy if exists admin_write on public.%I', t);
    execute format('create policy admin_write on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

drop policy if exists admin_read on public.heartbeats;
create policy admin_read on public.heartbeats for select to authenticated using (public.is_admin());

-- A small picture for each video, so the admin never downloads videos just to list them.
alter table public.media add column if not exists thumb text;

-- Bytes the screens have downloaded, one row per hour, for the Storage & Usage page.
create table if not exists public.downloads (
  hour timestamptz primary key,
  bytes bigint not null default 0
);
create or replace function public.screen_downloaded(p_screen uuid, p_bytes bigint) returns void
language sql security definer set search_path = public as $$
  insert into downloads(hour, bytes)
  select date_trunc('hour', now()), p_bytes from screens
  where id = p_screen and p_bytes between 1 and 52428800
  on conflict (hour) do update set bytes = downloads.bytes + excluded.bytes;
$$;
alter table public.downloads enable row level security;
revoke all on public.downloads from anon, authenticated;
grant select on public.downloads to authenticated;
grant execute on function public.screen_downloaded(uuid, bigint) to anon, authenticated;
drop policy if exists admin_read on public.downloads;
create policy admin_read on public.downloads for select to authenticated using (public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media','media', true, 52428800, array['image/*','video/*'])
on conflict (id) do nothing;

drop policy if exists signage_media_admin on storage.objects;
create policy signage_media_admin on storage.objects for all to authenticated
  using (bucket_id = 'media' and public.is_admin())
  with check (bucket_id = 'media' and public.is_admin());

-- screen sections (a hotel, a floor)
create table if not exists public.sections (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);
create unique index if not exists sections_name_key on public.sections (lower(name));
alter table public.screens add column if not exists section_id uuid references public.sections(id) on delete set null;
alter table public.sections enable row level security;
revoke all on public.sections from anon;
grant select on public.sections to anon, authenticated;
grant insert, update, delete on public.sections to authenticated;
drop policy if exists read_all on public.sections;
create policy read_all on public.sections for select to anon, authenticated using (true);
drop policy if exists admin_write on public.sections;
create policy admin_write on public.sections for all to authenticated using (public.is_admin()) with check (public.is_admin());
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='sections') then
    alter publication supabase_realtime add table public.sections;
  end if;
end $$;
