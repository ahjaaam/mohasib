create function public.assert_financial_period_open(p_company uuid, p_dossier uuid, p_date date)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  scope_id uuid := coalesce(p_dossier, p_company);
  period_key text;
begin
  if scope_id is null or p_date is null then raise exception 'financial_period_scope_required'; end if;
  period_key := scope_id::text || to_char(p_date, 'YYYY-MM');
  perform pg_advisory_xact_lock_shared(hashtextextended(period_key, 157));
  if exists (
    select 1 from public.accounting_periods p
    where p.mois = extract(month from p_date) and p.annee = extract(year from p_date)
      and p.is_locked and not coalesce(p.is_unlocked, false)
      and ((p_dossier is not null and p.dossier_id = p_dossier)
        or (p_dossier is null and p.company_id = p_company and p.dossier_id is null))
  ) then raise exception 'period_locked'; end if;
end;
$$;
revoke all on function public.assert_financial_period_open(uuid,uuid,date) from public, anon, authenticated;

create function public.guard_financial_period_write()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  old_row jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  new_row jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  row_data jsonb;
  date_field text := tg_argv[0];
  company uuid;
  dossier uuid;
  actor_owner uuid;
begin
  if tg_table_name = 'invoices' and tg_op = 'UPDATE'
    and (new_row - array['updated_at','montant_recu','montant_paye','reste_a_payer','paiements','status','payment_method','payment_reference','relance_count','last_relance_at'])
      is not distinct from
      (old_row - array['updated_at','montant_recu','montant_paye','reste_a_payer','paiements','status','payment_method','payment_reference','relance_count','last_relance_at'])
    and new_row->>'status' in ('sent','paid','overdue','partiellement_payee')
    and old_row->>'status' in ('sent','paid','overdue','partiellement_payee')
  then
    -- A settlement is guarded on its own evidence date. A standalone change to an issued
    -- invoice's payment terms is still an issued-document edit.
    if (new_row - array['updated_at','montant_recu','montant_paye','reste_a_payer','paiements','status','relance_count','last_relance_at'])
       is not distinct from (old_row - array['updated_at','montant_recu','montant_paye','reste_a_payer','paiements','status','relance_count','last_relance_at'])
       or new_row->>'paiements' is distinct from old_row->>'paiements' then
      return new;
    end if;
  end if;

  foreach row_data in array array[old_row, new_row] loop
    if row_data is null then continue; end if;
    if tg_table_name = 'invoices' and (
      coalesce(row_data->>'invoice_type', 'facture') not in ('facture','avoir_client')
      or row_data->>'status' = 'draft'
    ) then continue; end if;
    dossier := (row_data->>'dossier_id')::uuid;
    company := (row_data->>'company_id')::uuid;
    actor_owner := (row_data->>'user_id')::uuid;
    if dossier is null and company is null and actor_owner is not null then
      select id into company from public.companies where user_id = actor_owner;
    end if;
    perform public.assert_financial_period_open(company, dossier, (row_data->>date_field)::date);
  end loop;
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;
revoke all on function public.guard_financial_period_write() from public, anon, authenticated;

create trigger guard_journal_period before insert or update or delete on public.ecritures_comptables
for each row execute function public.guard_financial_period_write('date_ecriture');
create trigger guard_invoice_period before insert or update or delete on public.invoices
for each row execute function public.guard_financial_period_write('issue_date');
create trigger guard_settlement_period before insert or delete or update of montant, date_paiement, invoice_id, inbox_item_id, allocation_status, transaction_id
on public.invoice_payments for each row execute function public.guard_financial_period_write('date_paiement');
create trigger guard_transaction_period before insert or update or delete on public.transactions
for each row execute function public.guard_financial_period_write('date');

create function public.serialize_accounting_period_change()
returns trigger language plpgsql as $$
declare
  scope_id uuid := coalesce(new.dossier_id, new.company_id, old.dossier_id, old.company_id);
  y int := coalesce(new.annee, old.annee);
  m int := coalesce(new.mois, old.mois);
begin
  perform pg_advisory_xact_lock(hashtextextended(scope_id::text || to_char(make_date(y,m,1), 'YYYY-MM'),157));
  if tg_op = 'DELETE' then return old; else return new; end if;
end;
$$;
create trigger serialize_lock_change before insert or update or delete on public.accounting_periods
for each row execute function public.serialize_accounting_period_change();

revoke insert, update, delete on public.accounting_periods from anon, authenticated;

create function public.reopen_accounting_period(p_period uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  period public.accounting_periods%rowtype;
  owner uuid;
begin
  if actor is null or p_reason is null or length(btrim(p_reason)) not between 1 and 500 then
    raise exception 'period_reopen_reason_required';
  end if;
  select * into period from public.accounting_periods where id = p_period;
  if not found then raise exception 'period_reopen_forbidden'; end if;
  if period.dossier_id is null then
    select user_id into owner from public.companies where id = period.company_id;
  else
    select fiduciaire_user_id into owner from public.dossiers where id = period.dossier_id;
  end if;
  if owner is distinct from actor then raise exception 'period_reopen_forbidden'; end if;
  update public.accounting_periods set is_locked = false, is_unlocked = true,
    unlocked_by = actor, unlocked_at = now(), unlock_reason = btrim(p_reason)
  where id = p_period and is_locked and not coalesce(is_unlocked,false);
  if not found then raise exception 'period_not_locked'; end if;
  insert into public.audit_logs(user_id,company_id,dossier_id,action,entity_type,entity_id,new_values)
  values(actor,period.company_id,period.dossier_id,'REOPEN_ACCOUNTING_PERIOD','accounting_period',p_period,
    jsonb_build_object('reason',btrim(p_reason),'month',period.mois,'year',period.annee));
end;
$$;

revoke all on function public.reopen_accounting_period(uuid,text) from public, anon;
grant execute on function public.reopen_accounting_period(uuid,text) to authenticated;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 157, now()) on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
