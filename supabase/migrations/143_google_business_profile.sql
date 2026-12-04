create table public.google_business_connections (
  company_id uuid primary key references public.companies(id) on delete cascade,
  connection_id uuid not null default gen_random_uuid(),
  refresh_token_encrypted text not null
);

alter table public.google_business_connections enable row level security;
revoke all on public.google_business_connections from public, anon, authenticated;
grant select, insert, update, delete on public.google_business_connections to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 143, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
