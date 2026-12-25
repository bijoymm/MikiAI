-- Run after 002_device_commands.sql. Only expose the operations used by the app.
-- Require the per-user policies and active row filtering before enabling Data API access.
do $$
begin
  if exists (
    select from pg_class
    where oid in ('public.device_commands'::regclass,'public.device_heartbeats'::regclass)
      and not relrowsecurity
  ) or (select count(*) from pg_policies where schemaname = 'public'
    and tablename in ('device_commands','device_heartbeats')
    and cmd='ALL' and qual='(auth.uid() = user_id)' and with_check=qual) <> 2
  or (select count(*) from pg_policies where schemaname = 'public'
    and tablename in ('device_commands','device_heartbeats')) <> 2 then
    raise exception 'Review device row policies before enabling the bridge';
  end if;
  grant select, insert, update on public.device_heartbeats to authenticated;
  grant select, insert, update(status, result_output) on public.device_commands to authenticated;
end $$;
