-- MIKI AI Command Center — Phase Hybrid (Supabase Realtime Device Bridge)
-- Run this migration once inside the Supabase SQL Editor AFTER 001_miki_core.sql.
-- Enables controlling your Windows Desktop (.exe) directly from Web or Android (.apk)
-- without running Cloudflare Quick Tunnels. Strict RLS: auth.uid() = user_id.

create table if not exists public.device_heartbeats (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null check (device_id in ('home', 'office', 'mobile', 'web')),
  platform text not null default 'desktop-electron',
  hostname text,
  telemetry jsonb not null default '{}'::jsonb,
  last_seen_at timestamptz not null default timezone('utc', now()),
  unique (user_id, device_id)
);

alter table public.device_heartbeats enable row level security;

drop policy if exists "Users manage own device heartbeats" on public.device_heartbeats;
create policy "Users manage own device heartbeats"
  on public.device_heartbeats
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create table if not exists public.device_commands (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  target_device text not null default 'office' check (target_device in ('home', 'office')),
  source_platform text not null default 'web-browser',
  tool_name text not null,
  payload jsonb not null default '{}'::jsonb,
  risk_level text not null default 'low' check (risk_level in ('low', 'medium', 'high')),
  status text not null default 'queued'
    check (status in ('queued', 'running', 'completed', 'failed', 'denied')),
  result_output text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_device_commands_user_status
  on public.device_commands (user_id, target_device, status, created_at desc);

alter table public.device_commands enable row level security;

drop policy if exists "Users manage own device commands" on public.device_commands;
create policy "Users manage own device commands"
  on public.device_commands
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop trigger if exists trg_device_commands_updated_at on public.device_commands;
create trigger trg_device_commands_updated_at
  before update on public.device_commands
  for each row execute function public.set_updated_at();

-- Enable Supabase Realtime replication safely
do $$
begin
  alter publication supabase_realtime add table public.device_commands;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.device_heartbeats;
exception when duplicate_object then null;
end $$;
