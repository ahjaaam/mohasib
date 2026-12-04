alter table public.company_documents add column treasury_statement jsonb;

alter table public.treasury_accounts add column statement_account_key text;
alter table public.treasury_accounts add constraint treasury_accounts_company_statement_key
  unique (company_id, statement_account_key);

-- Archive the statement and update its account in the same database transaction.
create function public.record_treasury_statement() returns trigger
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

  insert into public.treasury_accounts (
    company_id, statement_account_key, name, bank_name, currency, current_balance,
    balance_as_of, updated_at, created_by
  ) values (
    (details->>'companyId')::uuid, details->>'accountKey', details->>'accountName',
    details->>'bankName', details->>'currency', (details->>'closingBalance')::numeric,
    (details->>'closingDate')::date, new.created_at, new.user_id
  )
  on conflict (company_id, statement_account_key) do update set
    name = excluded.name,
    bank_name = coalesce(excluded.bank_name, treasury_accounts.bank_name),
    current_balance = excluded.current_balance,
    balance_as_of = excluded.balance_as_of,
    is_active = true,
    updated_at = excluded.updated_at
  where treasury_accounts.updated_at <= excluded.updated_at;

  return new;
end;
$$;

create trigger record_treasury_statement
after insert on public.company_documents
for each row when (new.treasury_statement is not null)
execute function public.record_treasury_statement();

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 147, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
