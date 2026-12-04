alter table public.treasury_accounts
  add column statement_reference_suffix text
  check (statement_reference_suffix ~ '^[A-Z0-9]{4}$');

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 165, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
