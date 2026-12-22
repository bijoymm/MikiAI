-- MIKI AI Command Center — Universal Auto-Update Manifest & Admin Control
-- Run this migration once inside the Supabase SQL Editor AFTER 001_miki_core.sql.
-- Security:
--   - Anyone (authenticated or desktop/APK startup check) can SELECT active releases.
--   - ONLY users listed in public.app_update_admins can INSERT, UPDATE, or DELETE releases.
--   - NEVER store private GitHub tokens, PFX files, or Android keystores in this table.

create table if not exists public.app_update_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  note text not null default '',
  created_at timestamptz not null default timezone('utc', now())
);

alter table public.app_update_admins enable row level security;

drop policy if exists "Admins read own admin record" on public.app_update_admins;
create policy "Admins read own admin record"
  on public.app_update_admins
  for select
  using (auth.uid() = user_id);

-- Helper RPC to safely check whether the signed-in user is an update admin
create or replace function public.is_update_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.app_update_admins
    where user_id = auth.uid()
  );
$$;

revoke all on function public.is_update_admin() from public;
grant execute on function public.is_update_admin() to authenticated;

-- Centralized release manifest table covering Web, Windows (.exe) and Android (.apk)
create table if not exists public.app_releases (
  id uuid primary key default gen_random_uuid(),
  app_id text not null default 'com.mavxon.miki',
  platform text not null check (platform in ('web', 'windows', 'android')),
  channel text not null default 'stable' check (channel in ('stable', 'beta')),
  version text not null check (version ~ '^v?[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'),
  version_code integer check (version_code is null or version_code > 0),
  minimum_supported_version text not null default '1.0.0'
    check (minimum_supported_version ~ '^v?[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$'),
  mandatory boolean not null default false,
  release_notes text not null default '',
  download_url text not null check (download_url ~ '^https://'),
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-fA-F]{64}$'),
  size_bytes bigint check (size_bytes is null or size_bytes > 0),
  package_id text default 'com.mavxon.miki',
  signing_cert_sha256 text check (signing_cert_sha256 is null or signing_cert_sha256 ~ '^[0-9a-fA-F]{64}$'),
  publisher text,
  min_android_sdk integer check (min_android_sdk is null or min_android_sdk >= 21),
  is_active boolean not null default true,
  published_by uuid references auth.users(id) on delete set null,
  published_at timestamptz not null default timezone('utc', now()),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint android_requires_version_code check (platform <> 'android' or version_code is not null),
  constraint native_requires_sha256 check (platform = 'web' or sha256 is not null)
);

create index if not exists idx_app_releases_lookup
  on public.app_releases (platform, channel, is_active, published_at desc);

alter table public.app_releases enable row level security;

drop policy if exists "Read active releases" on public.app_releases;
drop policy if exists "Public read active releases" on public.app_releases;
create policy "Public read active releases"
  on public.app_releases
  for select
  to anon, authenticated
  using (is_active = true);

drop policy if exists "Update admins read all releases" on public.app_releases;
create policy "Update admins read all releases"
  on public.app_releases
  for select
  to authenticated
  using (public.is_update_admin());

drop policy if exists "Update admins insert releases" on public.app_releases;
create policy "Update admins insert releases"
  on public.app_releases
  for insert
  to authenticated
  with check (public.is_update_admin());

drop policy if exists "Update admins modify releases" on public.app_releases;
create policy "Update admins modify releases"
  on public.app_releases
  for update
  to authenticated
  using (public.is_update_admin())
  with check (public.is_update_admin());

drop policy if exists "Update admins delete releases" on public.app_releases;
create policy "Update admins delete releases"
  on public.app_releases
  for delete
  to authenticated
  using (public.is_update_admin());

drop trigger if exists trg_app_releases_updated_at on public.app_releases;
create trigger trg_app_releases_updated_at
  before update on public.app_releases
  for each row execute function public.set_updated_at();

-- IMPORTANT: Grant yourself admin publishing access by replacing the UUID below
-- with your auth.users.id from Supabase Authentication -> Users:
--
-- insert into public.app_update_admins (user_id, note)
-- values ('REPLACE-WITH-YOUR-USER-UUID', 'Primary Owner');
