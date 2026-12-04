-- Run scripts/numbers-trust-preflight.sql before rollout. No historical data is updated.
-- Rollback: drop trigger if exists guard_numbers_trust_invoice on public.invoices;
-- drop function if exists public.guard_numbers_trust_invoice();
-- alter table public.ecritures_comptables drop constraint if exists numbers_trust_line_amounts;
-- drop trigger if exists guard_numbers_trust_supplier_credit_period on public.avoirs_fournisseurs;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.ecritures_comptables'::regclass
    and conname='numbers_trust_line_amounts') then
    alter table public.ecritures_comptables
      add constraint numbers_trust_line_amounts check (
        coalesce(debit,0)>=0 and coalesce(credit,0)>=0
        and (coalesce(debit,0)=0 or coalesce(credit,0)=0)
        and coalesce(debit,0) <> 'NaN'::numeric and coalesce(credit,0) <> 'NaN'::numeric
      ) not valid;
  end if;
end;
$$;

create or replace function public.guard_numbers_trust_invoice()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  old_issued boolean := false;
  new_issued boolean := false;
  expected_source text;
begin
  if tg_op <> 'INSERT' then
    old_issued := coalesce(old.invoice_type,'facture') in ('facture','avoir_client')
      and old.status::text in ('sent','paid','overdue','partiellement_payee');
  end if;
  if tg_op <> 'DELETE' then
    new_issued := coalesce(new.invoice_type,'facture') in ('facture','avoir_client')
      and new.status::text in ('sent','paid','overdue','partiellement_payee');
  end if;

  if old_issued then
    if tg_op='DELETE' or not new_issued then raise exception 'issued_document_requires_credit_note'; end if;
    if new.invoice_type is distinct from old.invoice_type or new.linked_invoice_id is distinct from old.linked_invoice_id
      or new.user_id is distinct from old.user_id or new.dossier_id is distinct from old.dossier_id
    then raise exception 'issued_document_scope_immutable'; end if;
  end if;
  if new_issued and not old_issued then
    if upper(coalesce(new.currency,'MAD'))<>'MAD' then raise exception 'accounting_currency_not_supported'; end if;
    expected_source := case when new.invoice_type='avoir_client' then 'avoir_client' else 'invoice' end;
    if not exists (
      select 1 from public.accounting_booking_batches b
      where b.source_type=expected_source and b.source_id=new.id
        and b.dossier_id is not distinct from new.dossier_id
        and (exists(select 1 from public.companies c where c.id=b.company_id and c.user_id=new.user_id)
          or exists(select 1 from public.dossiers d where d.id=b.dossier_id and d.fiduciaire_user_id=new.user_id))
    ) then raise exception 'issued_document_booking_required'; end if;
    if not exists (
      select 1 from public.ecritures_comptables e
      where e.source_type=expected_source and e.source_id=new.id and e.is_validated
        and e.dossier_id is not distinct from new.dossier_id
        and (exists(select 1 from public.companies c where c.id=e.company_id and c.user_id=new.user_id)
          or exists(select 1 from public.dossiers d where d.id=e.dossier_id and d.fiduciaire_user_id=new.user_id))
    ) then raise exception 'issued_document_posting_required'; end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.guard_numbers_trust_invoice() from public, anon, authenticated;
drop trigger if exists guard_numbers_trust_invoice on public.invoices;
create trigger guard_numbers_trust_invoice before insert or update or delete on public.invoices
for each row execute function public.guard_numbers_trust_invoice();

drop trigger if exists guard_numbers_trust_supplier_credit_period on public.avoirs_fournisseurs;
do $$
declare
  date_column text;
begin
  select attname into date_column from pg_attribute
  where attrelid='public.avoirs_fournisseurs'::regclass and not attisdropped
    and attname in ('date','date_avoir') and atttypid='date'::regtype
  order by (attname='date') desc limit 1;
  if date_column is null then
    raise exception 'supplier_credit_note_date_column_missing';
  end if;
  execute format(
    'create trigger guard_numbers_trust_supplier_credit_period before insert or update or delete
     on public.avoirs_fournisseurs for each row execute function public.guard_financial_period_write(%L)',
    date_column
  );
end;
$$;

insert into public.app_schema_version(singleton, version, applied_at)
values (true,164,now()) on conflict (singleton) do update set version=greatest(public.app_schema_version.version,excluded.version),applied_at=now();
notify pgrst,'reload schema';
