-- MIKI AI Command Center — Phase 1 Core Schema (PostgreSQL / Supabase)
-- Run this migration once inside the Supabase SQL Editor.
-- Every table enforces Row Level Security (RLS) scoped strictly to auth.uid() = user_id.

-- 1. Helper trigger to maintain updated_at timestamps
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- 2. Operator Preferences (profile display name, avatar, voice, PC selection)
create table if not exists public.user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Operator',
  avatar_url text,
  voice_gender text not null default 'female' check (voice_gender in ('male', 'female')),
  pc_mode text not null default 'auto' check (pc_mode in ('auto', 'home', 'office')),
  focus_mode boolean not null default false,
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.user_preferences enable row level security;

create policy "Users manage own preferences"
  on public.user_preferences
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop trigger if exists trg_user_preferences_updated_at on public.user_preferences;
create trigger trg_user_preferences_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at();

-- 3. Persistent AI Memories
create table if not exists public.memories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  category text not null default 'Project'
    check (category in ('Preference', 'Project', 'Contact', 'System', 'Research')),
  content text not null,
  relevance integer not null default 90 check (relevance >= 0 and relevance <= 100),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_memories_user_updated on public.memories (user_id, updated_at desc);

alter table public.memories enable row level security;

create policy "Users manage own memories"
  on public.memories
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop trigger if exists trg_memories_updated_at on public.memories;
create trigger trg_memories_updated_at
  before update on public.memories
  for each row execute function public.set_updated_at();

-- 4. Agency & Project Knowledge Vault (pages, notes, specs, links queried by AI)
create table if not exists public.knowledge_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  source text not null default 'Local MD'
    check (source in ('Note', 'Local MD', 'Drive', 'PDF', 'Web', 'Project')),
  project_name text,
  tags text[] not null default '{}',
  content text not null,
  source_url text,
  chunks integer not null default 1 check (chunks >= 0),
  status text not null default 'indexed' check (status in ('indexed', 'syncing')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_knowledge_user_updated on public.knowledge_entries (user_id, updated_at desc);
create index if not exists idx_knowledge_user_project on public.knowledge_entries (user_id, project_name);

alter table public.knowledge_entries enable row level security;

create policy "Users manage own knowledge entries"
  on public.knowledge_entries
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop trigger if exists trg_knowledge_updated_at on public.knowledge_entries;
create trigger trg_knowledge_updated_at
  before update on public.knowledge_entries
  for each row execute function public.set_updated_at();

-- 5. Persistent Tasks
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  category text not null default 'Operations',
  priority text not null default 'medium' check (priority in ('high', 'medium', 'low')),
  due_time text not null default '17:00',
  completed boolean not null default false,
  assigned_agent text not null default 'Task Agent',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_tasks_user_created on public.tasks (user_id, created_at desc);

alter table public.tasks enable row level security;

create policy "Users manage own tasks"
  on public.tasks
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop trigger if exists trg_tasks_updated_at on public.tasks;
create trigger trg_tasks_updated_at
  before update on public.tasks
  for each row execute function public.set_updated_at();

-- 6. Calendar Events (local/synced schedule)
create table if not exists public.calendar_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day_label text not null default 'Today',
  event_time text not null default '09:00',
  title text not null,
  event_type text not null default 'meeting'
    check (event_type in ('meeting', 'automation', 'focus', 'reminder')),
  notes text not null default '',
  external_provider text,
  external_event_id text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_calendar_user_day on public.calendar_events (user_id, day_label, event_time);

alter table public.calendar_events enable row level security;

create policy "Users manage own calendar events"
  on public.calendar_events
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop trigger if exists trg_calendar_updated_at on public.calendar_events;
create trigger trg_calendar_updated_at
  before update on public.calendar_events
  for each row execute function public.set_updated_at();

-- 7. Conversation History
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  sender text not null check (sender in ('operator', 'miki')),
  text text not null,
  mode text not null default 'text' check (mode in ('voice', 'text')),
  model_used text,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_conversations_user_created on public.conversations (user_id, created_at desc);

alter table public.conversations enable row level security;

create policy "Users manage own conversations"
  on public.conversations
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 8. Generated Downloadable Files (CSV, JSON, TXT, MD, HTML, PDF/DOCX/XLSX metadata)
create table if not exists public.generated_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  filename text not null,
  mime_type text not null default 'text/plain;charset=utf-8',
  file_ext text not null default 'txt',
  source_agent text not null default 'research',
  summary text not null default '',
  content_text text,
  storage_path text,
  size_bytes integer not null default 0 check (size_bytes >= 0),
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_generated_files_user_created on public.generated_files (user_id, created_at desc);

alter table public.generated_files enable row level security;

create policy "Users manage own generated files"
  on public.generated_files
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 9. Action Audit Logs & Model Usage Tracking
create table if not exists public.action_audit_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor text not null default 'operator',
  action_type text not null,
  risk_level text not null default 'low' check (risk_level in ('low', 'medium', 'high')),
  approval_status text not null default 'auto'
    check (approval_status in ('auto', 'pending', 'approved', 'denied', 'expired')),
  target text not null default '',
  model_used text,
  outcome text not null default 'info' check (outcome in ('ok', 'warn', 'error', 'info')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_audit_logs_user_created on public.action_audit_logs (user_id, created_at desc);

alter table public.action_audit_logs enable row level security;

create policy "Users read own audit logs"
  on public.action_audit_logs
  for select
  using (auth.uid() = user_id);

create policy "Users insert own audit logs"
  on public.action_audit_logs
  for insert
  with check (auth.uid() = user_id);
