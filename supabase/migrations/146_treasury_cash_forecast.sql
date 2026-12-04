-- A date identifies a confirmed bank balance. Earlier accounts remain undated
-- until someone verifies their balance.
alter table public.treasury_accounts add column balance_as_of date;

alter table public.treasury_accounts
  add constraint treasury_accounts_id_company_key unique (id, company_id);

create table public.treasury_expected_movements (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  account_id uuid not null,
  label text not null check (char_length(btrim(label)) between 1 and 160),
  expected_on date not null,
  direction text not null check (direction in ('in', 'out')),
  amount numeric(15, 2) not null check (amount > 0 and amount < 'Infinity'::numeric),
  removed_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (account_id, company_id) references public.treasury_accounts(id, company_id) on delete cascade
);

create index treasury_expected_movements_company_date
  on public.treasury_expected_movements (company_id, expected_on, id) where removed_at is null;

alter table public.treasury_expected_movements enable row level security;
revoke all on public.treasury_expected_movements from public, anon, authenticated;
grant select, insert, update on public.treasury_expected_movements to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 146, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
