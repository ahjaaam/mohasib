create or replace function public.record_treasury_statement() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  details jsonb := new.treasury_statement;
begin
  if current_user <> 'service_role' or new.dossier_id is not null
    or new.document_category is distinct from 'Relevé bancaire' then
    raise exception 'Treasury statements must come from a business bank import';
  end if;

  -- An archive can identify its account without supplying a closing balance.
  if details->>'closingDate' is null or details->>'closingBalance' is null then
    return new;
  end if;

  insert into public.treasury_accounts (
    company_id, statement_account_key, name, bank_name, currency, current_balance,
    balance_as_of, updated_at, created_by
  ) values (
    (details->>'companyId')::uuid, details->>'accountKey', details->>'accountName',
    details->>'bankName', details->>'currency', (details->>'closingBalance')::numeric,
    (details->>'closingDate')::date, new.created_at, new.user_id
  )
  on conflict (company_id, statement_account_key) do update set
    bank_name = coalesce(treasury_accounts.bank_name, excluded.bank_name),
    current_balance = excluded.current_balance,
    balance_as_of = excluded.balance_as_of,
    is_active = true,
    updated_at = excluded.updated_at
  where treasury_accounts.balance_as_of is null
    or treasury_accounts.balance_as_of < excluded.balance_as_of
    or (treasury_accounts.balance_as_of = excluded.balance_as_of
      and treasury_accounts.updated_at <= excluded.updated_at);

  return new;
end;
$$;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 151, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
