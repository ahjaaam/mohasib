create table public.google_calendar_deadline_connections (
  user_id uuid primary key references public.users(id) on delete cascade,
  google_subject text,
  google_email text,
  calendar_id text,
  refresh_token_encrypted text,
  last_synced_at timestamptz,
  sync_lock_until timestamptz
);

alter table public.google_calendar_deadline_connections enable row level security;
revoke all on public.google_calendar_deadline_connections from public, anon, authenticated;
grant select, insert, update on public.google_calendar_deadline_connections to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 141, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
