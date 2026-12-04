alter table public.transactions
  add column statement_account_key text check (statement_account_key ~ '^[a-f0-9]{64}$'),
  add column statement_balance_after numeric(15,2);

-- Backfill explicit links preserved by the previous reconciliation importer.
with unique_reverse_links as (
  select transaction_id, min(id::text)::uuid as bank_line_id
  from public.bank_statement_lines
  where transaction_id is not null
  group by transaction_id
  having count(*) = 1
), linked as (
  select tx.id,
    regexp_replace(upper(trim(stmt.account_number)), '[[:space:].-]', '', 'g') as reference,
    line.balance_after
  from public.transactions tx
  left join unique_reverse_links reverse_link on reverse_link.transaction_id = tx.id and tx.bank_line_id is null
  join public.bank_statement_lines line on line.id = coalesce(tx.bank_line_id, reverse_link.bank_line_id)
  join public.bank_statements stmt on stmt.id = line.statement_id
  left join public.companies company on company.id = stmt.company_id
  where tx.dossier_id is null and tx.source = 'bank_import'
    and coalesce(company.user_id, stmt.user_id) = tx.user_id
    and coalesce(tx.currency, 'MAD') = 'MAD'
)
update public.transactions tx
set statement_account_key = encode(sha256(convert_to('MAD:' || linked.reference, 'UTF8')), 'hex'),
    statement_balance_after = case
      when abs(linked.balance_after) < 10000000000000 then linked.balance_after
    end
from linked
where tx.id = linked.id and linked.reference ~ '^[A-Z0-9]{4,40}$';

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 148, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
