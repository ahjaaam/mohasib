alter table public.ecritures_comptables
  add column is_rounding_residual boolean not null default false;

create function public.validate_posted_source_balance()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  line public.ecritures_comptables%rowtype;
  row_count bigint;
  net numeric;
begin
  foreach line in array array[old, new] loop
    if line is null or line.source_id is null or line.source_type is null then continue; end if;
    if not exists (
      select 1 from public.accounting_booking_batches batch
      where batch.company_id is not distinct from line.company_id
        and batch.dossier_id is not distinct from line.dossier_id
        and batch.source_id = line.source_id and batch.source_type = line.source_type
    ) and not (
      line.source_type in ('salary_accrual','salary_payment','salary_social_payment','salary_ir_payment')
      and exists (
        select 1 from public.bulletins_paie pay
        where pay.id = line.source_id and pay.company_id is not distinct from line.company_id
          and pay.dossier_id is not distinct from line.dossier_id
      )
    ) then
      if tg_op = 'INSERT' then raise exception 'accounting_booking_batch_required'; end if;
      continue;
    end if;
    select count(*), sum(coalesce(e.debit,0)-coalesce(e.credit,0)) into row_count, net
    from public.ecritures_comptables e
    where e.company_id is not distinct from line.company_id and e.dossier_id is not distinct from line.dossier_id
      and e.source_id = line.source_id and e.source_type = line.source_type;
    if row_count < 2 or net <> 0 then raise exception 'accounting_booking_unbalanced'; end if;
  end loop;
  if tg_op = 'INSERT' and (new.source_id is null or new.source_type is null) then
    raise exception 'accounting_booking_batch_required';
  end if;
  return null;
end;
$$;
revoke all on function public.validate_posted_source_balance() from public, anon, authenticated;
create constraint trigger validate_posted_source_balance_trigger
after insert or update or delete on public.ecritures_comptables
deferrable initially deferred for each row execute function public.validate_posted_source_balance();

create or replace function public.book_accounting_entries(
  p_company_id uuid,
  p_dossier_id uuid,
  p_source_type text,
  p_source_id uuid,
  p_entries jsonb
) returns boolean
language plpgsql
security invoker
set search_path = public
as $$
declare
  entry jsonb;
  total_debit numeric;
  total_credit numeric;
  posted_debit numeric;
  posted_credit numeric;
  residual numeric;
  residual_account text;
  booking_settings jsonb;
  first_entry jsonb;
  source_currency text;
begin
  if num_nonnulls(p_company_id, p_dossier_id) <> 1 then
    raise exception 'accounting_booking_scope_invalid';
  end if;
  if p_source_id is null or nullif(trim(p_source_type), '') is null then
    raise exception 'accounting_booking_source_invalid';
  end if;
  if p_source_type in ('invoice','avoir_client') then
    select currency into source_currency from public.invoices where id = p_source_id;
  elsif p_source_type = 'bank' then
    select currency into source_currency from public.transactions where id = p_source_id;
  elsif p_source_type = 'purchase' then
    select ocr_data->>'currency' into source_currency from public.receipts where id = p_source_id;
  elsif p_source_type = 'supplier_credit_note' then
    select r.ocr_data->>'currency' into source_currency
    from public.avoirs_fournisseurs n join public.receipts r on r.id = coalesce(n.source_receipt_id,n.linked_receipt_id)
    where n.id = p_source_id;
  end if;
  if upper(coalesce(source_currency,'MAD')) <> 'MAD' then raise exception 'accounting_currency_not_supported'; end if;
  if jsonb_typeof(p_entries) is distinct from 'array' or jsonb_array_length(p_entries) < 2 then
    raise exception 'accounting_booking_entries_invalid';
  end if;
  if exists (
    select 1
    from jsonb_array_elements(p_entries) as item(value)
    where value->>'source_id' is distinct from p_source_id::text
      or value->>'source_type' is distinct from p_source_type
      or nullif(trim(value->>'journal'), '') is null
      or nullif(trim(value->>'compte'), '') is null
      or nullif(trim(value->>'date_ecriture'), '') is null
      or coalesce((value->>'debit')::numeric, 0) < 0
      or coalesce((value->>'credit')::numeric, 0) < 0
      or coalesce((value->>'debit')::numeric, 0) >= 10000000000000
      or coalesce((value->>'credit')::numeric, 0) >= 10000000000000
      or (
        coalesce((value->>'debit')::numeric, 0) > 0
        and coalesce((value->>'credit')::numeric, 0) > 0
      )
  ) then
    raise exception 'accounting_booking_entry_invalid';
  end if;

  select
    sum(coalesce((value->>'debit')::numeric, 0)),
    sum(coalesce((value->>'credit')::numeric, 0)),
    sum(round(coalesce((value->>'debit')::numeric, 0), 2)),
    sum(round(coalesce((value->>'credit')::numeric, 0), 2))
  into total_debit, total_credit, posted_debit, posted_credit
  from jsonb_array_elements(p_entries) as item(value);

  if total_debit <> total_credit then raise exception 'accounting_booking_unbalanced'; end if;
  residual := posted_debit - posted_credit;
  if residual <> 0 then
    if p_dossier_id is null then
      select accounting_settings into booking_settings from public.companies where id = p_company_id;
    else
      select accounting_settings into booking_settings from public.dossiers where id = p_dossier_id;
    end if;
    residual_account := booking_settings->>(case when residual > 0 then 'roundingCreditAccount' else 'roundingDebitAccount' end);
    if residual_account is null or residual_account !~ '^[1-7][0-9]{3,11}$' then
      raise exception 'accounting_rounding_account_required';
    end if;
    first_entry := p_entries->0;
  end if;

  begin
    insert into public.accounting_booking_batches (
      company_id, dossier_id, source_type, source_id
    ) values (
      p_company_id, p_dossier_id, p_source_type, p_source_id
    );
  exception when unique_violation then
    return false;
  end;

  for entry in
    select value from jsonb_array_elements(p_entries) as item(value)
  loop
    insert into public.ecritures_comptables (
      company_id,
      dossier_id,
      numero_piece,
      date_ecriture,
      journal,
      compte,
      compte_label,
      debit,
      credit,
      libelle,
      source_type,
      source_id,
      is_validated
    ) values (
      p_company_id,
      p_dossier_id,
      nullif(entry->>'numero_piece', ''),
      (entry->>'date_ecriture')::date,
      entry->>'journal',
      entry->>'compte',
      nullif(entry->>'compte_label', ''),
      round(coalesce((entry->>'debit')::numeric, 0), 2),
      round(coalesce((entry->>'credit')::numeric, 0), 2),
      nullif(entry->>'libelle', ''),
      p_source_type,
      p_source_id,
      true
    );
  end loop;

  if residual <> 0 then
    insert into public.ecritures_comptables (
      company_id, dossier_id, numero_piece, date_ecriture, journal, compte, compte_label,
      debit, credit, libelle, source_type, source_id, is_rounding_residual, is_validated
    ) values (
      p_company_id, p_dossier_id, nullif(first_entry->>'numero_piece', ''), (first_entry->>'date_ecriture')::date,
      first_entry->>'journal', residual_account, 'Écart d’arrondi',
      greatest(-residual, 0), greatest(residual, 0), 'Écart d’arrondi des lignes', p_source_type, p_source_id, true, true
    );
  end if;
  return true;
end;
$$;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 156, now()) on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
