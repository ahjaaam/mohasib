create table public.bank_statement_imports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id),
  dossier_id uuid references public.dossiers(id),
  actor_id uuid not null references auth.users(id),
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  opening_balance numeric(15,2) not null,
  closing_balance numeric(15,2) not null,
  closing_date date not null,
  account_key text,
  resolution_note text,
  rows jsonb not null,
  created_at timestamptz not null default now(),
  unique nulls not distinct (owner_id, dossier_id, fingerprint)
);
alter table public.bank_statement_imports enable row level security;
revoke all on public.bank_statement_imports from public, anon, authenticated;

alter table public.transactions add column bank_statement_import_id uuid references public.bank_statement_imports(id);

create function public.require_verified_bank_import()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.source = 'bank_import' and new.bank_statement_import_id is null then
    raise exception 'bank_statement_verification_required';
  end if;
  return new;
end;
$$;
create trigger require_verified_bank_import_trigger before insert on public.transactions
for each row execute function public.require_verified_bank_import();

create function public.commit_verified_bank_statement(
  p_owner uuid, p_dossier uuid, p_fingerprint text, p_opening numeric, p_closing numeric,
  p_closing_date date, p_account_key text, p_resolution_note text, p_rows jsonb
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  company uuid;
  prior public.bank_statement_imports%rowtype;
  import_id uuid;
  total numeric;
begin
  if actor is null or not (actor = p_owner or coalesce(public.member_has_permission('accounting', 'create', p_owner, p_dossier), false)) then
    raise exception 'bank_import_forbidden';
  end if;
  if p_dossier is not null and not exists (
    select 1 from public.dossiers where id = p_dossier and fiduciaire_user_id = p_owner
  ) then raise exception 'bank_import_forbidden'; end if;
  if p_dossier is null then
    select id into company from public.companies where user_id = p_owner;
    if company is null then raise exception 'bank_import_forbidden'; end if;
  end if;
  if p_fingerprint is null or p_fingerprint !~ '^[a-f0-9]{64}$'
    or p_opening is null or abs(p_opening) >= 10000000000000 or round(p_opening, 2) <> p_opening
    or p_closing is null or abs(p_closing) >= 10000000000000 or round(p_closing, 2) <> p_closing
    or p_closing_date is null or p_closing_date > (now() at time zone 'Africa/Casablanca')::date
    or p_account_key is not null and p_account_key !~ '^[a-f0-9]{64}$'
    or length(p_resolution_note) > 500
    or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 5000
  then raise exception 'bank_import_invalid'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_owner::text || coalesce(p_dossier::text, '') || p_fingerprint, 155));
  select * into prior from public.bank_statement_imports
  where owner_id = p_owner and dossier_id is not distinct from p_dossier and fingerprint = p_fingerprint;
  if found then
    if prior.rows is distinct from p_rows or prior.opening_balance is distinct from p_opening
      or prior.closing_balance is distinct from p_closing or prior.closing_date is distinct from p_closing_date
      or prior.account_key is distinct from p_account_key then
      raise exception 'bank_statement_already_imported';
    end if;
    return jsonb_build_object('id', prior.id, 'row_count', jsonb_array_length(prior.rows), 'replayed', true);
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_rows) as r(date date, amount numeric, balance numeric, description text)
    where r.date is null or r.date > p_closing_date or r.amount is null or r.amount = 0
      or abs(r.amount) >= 10000000000 or round(r.amount, 2) <> r.amount
      or (r.balance is not null and (abs(r.balance) >= 10000000000000 or round(r.balance, 2) <> r.balance))
      or nullif(btrim(r.description), '') is null
  ) then raise exception 'bank_import_row_invalid'; end if;
  select coalesce(sum(r.amount), 0) into total from jsonb_to_recordset(p_rows) as r(amount numeric);
  if p_opening + total <> p_closing then raise exception 'bank_import_balance_mismatch'; end if;

  if exists (
    select 1 from public.accounting_periods p
    join (
      select p_closing_date as day
      union select r.date from jsonb_to_recordset(p_rows) as r(date date)
    ) dates on p.mois = extract(month from dates.day) and p.annee = extract(year from dates.day)
    where p.is_locked and not coalesce(p.is_unlocked, false)
      and ((p_dossier is null and p.company_id = company and p.dossier_id is null) or p.dossier_id = p_dossier)
  ) then raise exception 'period_locked'; end if;

  insert into public.bank_statement_imports (
    owner_id, dossier_id, actor_id, fingerprint, opening_balance, closing_balance,
    closing_date, account_key, resolution_note, rows
  ) values (p_owner, p_dossier, actor, p_fingerprint, p_opening, p_closing, p_closing_date, p_account_key,
    nullif(btrim(p_resolution_note), ''), p_rows) returning id into import_id;

  insert into public.transactions (
    user_id, dossier_id, type, description, amount, date, category, currency, source,
    bank_reference, statement_account_key, statement_balance_after, workflow_status, bank_statement_import_id
  )
  select p_owner, p_dossier, case when r.amount > 0 then 'income' else 'expense' end::public.transaction_type,
    r.description, abs(r.amount), r.date, r.category, 'MAD', 'bank_import', r.reference, p_account_key, r.balance, 'imported', import_id
  from jsonb_to_recordset(p_rows) as r(date date, description text, amount numeric, category text, reference text, balance numeric);

  return jsonb_build_object('id', import_id, 'row_count', jsonb_array_length(p_rows), 'replayed', false);
end;
$$;

revoke all on function public.commit_verified_bank_statement(uuid, uuid, text, numeric, numeric, date, text, text, jsonb) from public, anon;
grant execute on function public.commit_verified_bank_statement(uuid, uuid, text, numeric, numeric, date, text, text, jsonb) to authenticated;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 155, now()) on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
