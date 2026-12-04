create table public.workspace_calendar_events (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  owner_id uuid not null references public.users(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null default '' check (char_length(description) <= 4000),
  event_date date not null,
  start_time time,
  end_time time,
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  check ((start_time is null and end_time is null) or (start_time is not null and end_time is not null and end_time > start_time))
);
create index workspace_calendar_events_company_date on public.workspace_calendar_events(company_id, event_date) where removed_at is null;
alter table public.workspace_calendar_events enable row level security;
revoke all on public.workspace_calendar_events from public, anon, authenticated;
grant select, insert, update on public.workspace_calendar_events to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 149, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
