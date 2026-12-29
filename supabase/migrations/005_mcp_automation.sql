begin;

create table public.mcp_servers (
  user_id uuid not null references auth.users(id) on delete cascade,
  server_id text not null check (server_id ~ '^[a-zA-Z0-9_.-]{1,64}$'),
  config jsonb not null check (jsonb_typeof(config) = 'object' and config ? 'transport'
    and config - array['transport','timeoutMs','allowLocal'] = '{}'::jsonb),
  secrets_encrypted jsonb not null check (
    (jsonb_typeof(secrets_encrypted) = 'object' and secrets_encrypted ?& array['salt','iv','ciphertext','version']
       and secrets_encrypted - array['salt','iv','ciphertext','version'] = '{}'::jsonb)),
  updated_at timestamptz not null default now(),
  primary key (user_id, server_id)
);

create table public.mcp_audit_logs (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  server_id text not null,
  tool text not null,
  risk text not null check (risk in ('low','medium','high','critical')),
  approval text not null check (approval in ('pending','approved','auto','denied')),
  status text not null check (status in ('succeeded','failed','cancelled','denied')),
  duration_ms integer not null check (duration_ms >= 0),
  summary text not null check (length(summary) <= 240),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table public.mcp_background_jobs (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  server_id text not null,
  tool text not null,
  payload_encrypted jsonb not null check (jsonb_typeof(payload_encrypted) = 'object'
    and payload_encrypted ?& array['salt','iv','ciphertext','version']
    and payload_encrypted - array['salt','iv','ciphertext','version'] = '{}'::jsonb
    and length(payload_encrypted::text) <= 90000),
  status text not null default 'queued' check (status in ('queued','running','succeeded','failed','cancelled')),
  claim_token uuid,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  primary key (user_id, id)
);
create index mcp_background_jobs_pending on public.mcp_background_jobs (user_id, created_at) where status = 'queued';

create table public.chat_threads (
  user_id uuid not null references auth.users(id) on delete cascade,
  thread_id text not null default 'default',
  title text not null default 'Conversation',
  created_at timestamptz not null default now(),
  primary key (user_id, thread_id)
);

create table public.chat_messages (
  user_id uuid not null,
  thread_id text not null default 'default',
  id uuid not null default gen_random_uuid(),
  sender text not null check (sender in ('operator','miki')),
  text text not null,
  mode text not null default 'text' check (mode in ('voice','text')),
  model_used text,
  created_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, thread_id) references public.chat_threads(user_id, thread_id) on delete cascade
);
create index chat_messages_thread_time on public.chat_messages (user_id, thread_id, created_at desc, id desc);

do $$
declare relation text;
begin
  foreach relation in array array['mcp_servers','mcp_audit_logs','mcp_background_jobs','chat_threads','chat_messages']
  loop
    execute format('alter table public.%I enable row level security', relation);
    execute format('revoke all on public.%I from anon, authenticated', relation);
    execute format('grant select, insert, update, delete on public.%I to authenticated', relation);
    execute format('create policy owner_only on public.%I for all to authenticated
      using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', relation);
  end loop;
end $$;

create function public.claim_mcp_job(target uuid)
returns setof public.mcp_background_jobs
language sql
security invoker
set search_path = ''
as $$
  update public.mcp_background_jobs
  set status = 'running', claim_token = gen_random_uuid(), started_at = now()
  where id = target and user_id = (select auth.uid()) and status = 'queued'
  returning *;
$$;
revoke all on function public.claim_mcp_job(uuid) from public;
grant execute on function public.claim_mcp_job(uuid) to authenticated;

-- Keep existing desktop and mobile builds able to contribute to the default thread.
create function public.mirror_miki_conversation()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.chat_messages where user_id = old.user_id and id = old.id and thread_id = 'default';
    return old;
  end if;
  insert into public.chat_threads (user_id) values (new.user_id) on conflict do nothing;
  insert into public.chat_messages (user_id, id, sender, text, mode, model_used, created_at)
  values (new.user_id, new.id, new.sender, new.text, new.mode, new.model_used, new.created_at)
  on conflict (user_id, id) do update set sender = excluded.sender, text = excluded.text,
    mode = excluded.mode, model_used = excluded.model_used;
  return new;
end;
$$;
create trigger mirror_miki_conversation after insert or update or delete on public.conversations
  for each row execute function public.mirror_miki_conversation();

insert into public.chat_threads (user_id)
select distinct user_id from public.conversations on conflict do nothing;
insert into public.chat_messages (user_id, id, sender, text, mode, model_used, created_at)
select user_id, id, sender, text, mode, model_used, created_at from public.conversations on conflict do nothing;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime' and not puballtables) then
    alter publication supabase_realtime add table public.mcp_background_jobs, public.chat_messages;
  end if;
end $$;

commit;
