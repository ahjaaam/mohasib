alter table public.user_preferences add column overview_preferences jsonb;
alter table public.notifications add column seen_at timestamptz;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 169, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
