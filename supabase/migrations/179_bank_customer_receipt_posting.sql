create function public.bank_receipt_receivable(p_invoice uuid, p_company uuid, p_dossier uuid, p_date date)
returns text
language plpgsql set search_path = public as $$
declare
  account_count integer;
  account_code text;
begin
  select count(distinct e.compte), min(e.compte) into account_count, account_code
  from public.ecritures_comptables e
  where e.company_id is not distinct from p_company and e.dossier_id is not distinct from p_dossier
    and e.source_type = 'invoice' and e.source_id = p_invoice and e.is_validated
    and not e.is_rounding_residual and e.debit > 0 and e.compte like '3%'
    and e.date_ecriture <= p_date;
  if account_count <> 1 then raise exception 'bank_receipt_invoice_posting_required'; end if;
  return account_code;
end;
$$;
revoke all on function public.bank_receipt_receivable(uuid, uuid, uuid, date) from public, anon, authenticated;

-- Only receipts posted by this workflow may use their 4497 balance for later matches.
create table public.bank_receipt_suspense (
  transaction_id uuid primary key references public.transactions(id),
  remaining numeric(15,2) not null check (remaining >= 0)
);
alter table public.bank_receipt_suspense enable row level security;
revoke all on public.bank_receipt_suspense from public, anon, authenticated;

create function public.post_bank_receipt(
  p_transaction uuid, p_company uuid, p_dossier uuid, p_counterpart text,
  p_preview boolean, p_expected_entries jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  movement public.transactions%rowtype;
  config jsonb;
  bank_account text;
  common jsonb;
  lines jsonb;
  allocation record;
  remainder numeric;
  allocated numeric := 0;
  has_legacy_match boolean := false;
  suspense numeric := 0;
begin
  select * into movement from public.transactions where id = p_transaction for update;
  if not found or actor is null or num_nonnulls(p_company, p_dossier) <> 1
    or movement.dossier_id is distinct from p_dossier
    or (actor is distinct from movement.user_id and not coalesce(public.member_has_permission('accounting', 'create', movement.user_id, p_dossier), false))
  then raise exception 'bank_receipt_unavailable'; end if;
  if p_dossier is null then
    select accounting_settings into config from public.companies where id = p_company and user_id = movement.user_id;
  else
    select accounting_settings into config from public.dossiers
    where id = p_dossier and fiduciaire_user_id = movement.user_id;
  end if;
  if not found then raise exception 'bank_receipt_unavailable'; end if;
  if movement.type is distinct from 'income' or upper(coalesce(movement.currency, 'MAD')) <> 'MAD'
    or movement.amount is null or movement.amount <= 0 or movement.amount <> round(movement.amount, 2)
    or movement.date is null or movement.date > (now() at time zone 'Africa/Casablanca')::date
  then raise exception 'bank_receipt_invalid'; end if;
  if movement.workflow_status = 'posted' then
    if not p_preview then return jsonb_build_object('replayed', true); end if;
    raise exception 'bank_receipt_already_posted';
  end if;
  if exists (
    select 1 from public.ecritures_comptables e
    where e.source_type = 'bank' and e.source_id = movement.id
      and e.company_id is not distinct from p_company and e.dossier_id is not distinct from p_dossier
  ) then raise exception 'bank_receipt_legacy_entry'; end if;

  bank_account := case when jsonb_typeof(config->'bankAccount') = 'string'
      and config->>'bankAccount' ~ '^5[0-9]{3,11}$' then config->>'bankAccount' else '5141' end;
  common := jsonb_build_object(
    'source_type', 'bank', 'source_id', movement.id, 'journal', 'BQ',
    'date_ecriture', movement.date, 'libelle', movement.description
  );
  lines := jsonb_build_array(common || jsonb_build_object('compte', bank_account, 'debit', movement.amount, 'credit', 0));

  for allocation in
    select pay.id, pay.invoice_id, pay.montant, pay.company_id, pay.dossier_id as payment_dossier_id,
      i.invoice_number, i.user_id, i.dossier_id
    from public.invoice_payments pay left join public.invoices i on i.id = pay.invoice_id
    where pay.transaction_id = movement.id and pay.allocation_status = 'confirmed'
      and pay.payment_type = 'encaissement'
    order by pay.id
  loop
    if allocation.user_id is distinct from movement.user_id
      or allocation.dossier_id is distinct from p_dossier
      or allocation.payment_dossier_id is distinct from p_dossier
      or allocation.company_id is distinct from p_company or allocation.montant <= 0
    then raise exception 'bank_receipt_invalid_allocation'; end if;
    lines := lines || jsonb_build_array(common || jsonb_build_object(
      'compte', public.bank_receipt_receivable(allocation.invoice_id, p_company, p_dossier, movement.date),
      'numero_piece', allocation.invoice_number, 'debit', 0, 'credit', allocation.montant,
      'libelle', concat_ws(' — ', movement.description, allocation.invoice_number)
    ));
    allocated := allocated + allocation.montant;
    has_legacy_match := has_legacy_match or coalesce(allocation.invoice_id = movement.invoice_id, false);
  end loop;
  if movement.invoice_id is not null and not has_legacy_match then
    raise exception 'bank_receipt_confirm_allocation';
  end if;
  remainder := movement.amount - allocated;
  if remainder < 0 then raise exception 'bank_receipt_invalid_allocation'; end if;
  if remainder > 0 then
    if p_counterpart = '4497' or (allocated > 0 and (
      p_preview or p_expected_entries is null or nullif(btrim(movement.review_reason), '') is null
    )) then
      p_counterpart := '4497';
      suspense := remainder;
    elsif p_counterpart is null or p_counterpart !~ '^[347][0-9]{3,11}$' then
      raise exception 'bank_receipt_counterpart_invalid';
    end if;
    lines := lines || jsonb_build_array(common || jsonb_build_object(
      'compte', p_counterpart, 'debit', 0, 'credit', remainder
    ));
  end if;

  if p_preview then
    return jsonb_build_object('entries', lines, 'allocated', allocated, 'remainder', remainder, 'suspense', suspense);
  end if;
  if p_expected_entries is not null and p_expected_entries is distinct from lines then
    raise exception 'bank_receipt_preview_changed';
  end if;
  if movement.workflow_status is distinct from 'reviewed' or movement.vat_status = 'pending_evidence' then
    raise exception 'bank_receipt_review_required';
  end if;
  if remainder > 0 and p_counterpart <> '4497' and nullif(btrim(movement.review_reason), '') is null then
    raise exception 'bank_receipt_classification_evidence_required';
  end if;
  if remainder > 0 and (allocated = 0 or p_counterpart <> '4497')
    and movement.counterpart_account is distinct from p_counterpart then
    raise exception 'bank_receipt_preview_changed';
  end if;
  perform public.assert_financial_period_open(p_company, p_dossier, movement.date);
  if suspense > 0 then
    lines := jsonb_set(lines, array['-1', 'compte_label'], to_jsonb('Comptes transitoires ou d’attente – créditeurs'::text));
  end if;
  if not public.book_accounting_entries(p_company, p_dossier, 'bank', movement.id, lines) then
    raise exception 'bank_receipt_legacy_entry';
  end if;
  if suspense > 0 then
    insert into public.bank_receipt_suspense values (movement.id, suspense);
  end if;
  update public.transactions
  set workflow_status = 'posted', posted_by = actor, posted_at = now(),
      counterpart_account = case when allocated > 0 and remainder = 0 then null else p_counterpart end
  where id = movement.id;
  return jsonb_build_object('replayed', false);
end;
$$;
revoke all on function public.post_bank_receipt(uuid, uuid, uuid, text, boolean, jsonb) from public, anon;
grant execute on function public.post_bank_receipt(uuid, uuid, uuid, text, boolean, jsonb) to authenticated;

create function public.post_bank_receipt_allocation()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  movement public.transactions%rowtype;
  invoice public.invoices%rowtype;
  company uuid;
  common jsonb;
begin
  if tg_op <> 'INSERT' and old.transaction_id is not null
    and old.payment_type = 'encaissement' and old.allocation_status = 'confirmed' then
    select * into movement from public.transactions where id = old.transaction_id for update;
    if movement.workflow_status = 'posted' then
      if tg_op = 'DELETE' or (old.transaction_id, old.invoice_id, old.montant, old.date_paiement, old.allocation_status, old.payment_type, old.company_id, old.dossier_id)
        is distinct from (new.transaction_id, new.invoice_id, new.montant, new.date_paiement, new.allocation_status, new.payment_type, new.company_id, new.dossier_id)
      then raise exception 'bank_receipt_allocation_immutable'; end if;
      return new;
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if new.transaction_id is null or new.allocation_status is distinct from 'confirmed'
    or new.payment_type is distinct from 'encaissement'
  then return new; end if;

  select * into strict movement from public.transactions where id = new.transaction_id for update;
  if tg_op = 'INSERT' and exists (
    select 1 from public.invoice_payments p
    where p.id <> new.id and p.invoice_id = new.invoice_id and p.transaction_id is null
      and p.allocation_status = 'confirmed' and p.payment_type = 'encaissement'
      and p.match_method = 'manual_payment_entry'
      and p.date_paiement = movement.date and p.montant = new.montant
      and nullif(lower(btrim(p.reference)), '') = nullif(lower(btrim(new.reference)), '')
      and lower(btrim(coalesce(p.mode_paiement, ''))) not in ('espèces', 'especes', 'cash')
  ) then raise exception 'bank_receipt_link_existing_payment'; end if;
  if movement.workflow_status is distinct from 'posted' then return new; end if;
  update public.bank_receipt_suspense set remaining = remaining - new.montant
  where transaction_id = movement.id and new.montant > 0 and remaining >= new.montant;
  if not found then raise exception 'bank_receipt_suspense_unavailable'; end if;

  select * into strict invoice from public.invoices where id = new.invoice_id;
  if invoice.user_id is distinct from movement.user_id or invoice.dossier_id is distinct from movement.dossier_id
  then raise exception 'bank_receipt_invalid_allocation'; end if;
  if movement.dossier_id is null then
    select id into strict company from public.companies where user_id = movement.user_id;
  end if;
  if new.company_id is distinct from company or new.dossier_id is distinct from movement.dossier_id
  then raise exception 'bank_receipt_invalid_allocation'; end if;
  perform public.assert_financial_period_open(company, movement.dossier_id, movement.date);

  common := jsonb_build_object(
    'source_type', 'bank_receipt_allocation', 'source_id', new.id, 'journal', 'OD',
    'date_ecriture', movement.date, 'numero_piece', invoice.invoice_number,
    'libelle', concat_ws(' — ', 'Affectation d’un encaissement en attente', movement.description, invoice.invoice_number)
  );
  if not public.book_accounting_entries(company, movement.dossier_id, 'bank_receipt_allocation', new.id,
    jsonb_build_array(
      common || jsonb_build_object('compte', '4497', 'compte_label', 'Comptes transitoires ou d’attente – créditeurs',
        'debit', new.montant, 'credit', 0),
      common || jsonb_build_object('compte', public.bank_receipt_receivable(invoice.id, company, movement.dossier_id, movement.date),
        'debit', 0, 'credit', new.montant)
    )
  ) then raise exception 'bank_receipt_allocation_immutable'; end if;
  return new;
end;
$$;
revoke all on function public.post_bank_receipt_allocation() from public, anon, authenticated;
create trigger post_bank_receipt_allocation
after insert or delete or update of transaction_id, invoice_id, montant, date_paiement, allocation_status, payment_type, company_id, dossier_id
on public.invoice_payments for each row execute function public.post_bank_receipt_allocation();

create function public.link_bank_receipt_payment(p_transaction uuid, p_payment uuid default null)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  movement public.transactions%rowtype;
  payment public.invoice_payments%rowtype;
  remaining numeric;
  options jsonb;
begin
  select * into movement from public.transactions where id = p_transaction for update;
  if not found or actor is null
    or (actor is distinct from movement.user_id and not coalesce(public.member_has_permission('accounting', 'create', movement.user_id, movement.dossier_id), false))
  then raise exception 'bank_receipt_unavailable'; end if;
  if movement.type <> 'income' or upper(coalesce(movement.currency, 'MAD')) <> 'MAD'
    or movement.date > (now() at time zone 'Africa/Casablanca')::date
  then
    if p_payment is null then return '[]'::jsonb; end if;
    raise exception 'bank_receipt_invalid';
  end if;
  if p_payment is not null then
    select * into payment from public.invoice_payments where id = p_payment for update;
    if not found then raise exception 'bank_receipt_payment_link_unavailable'; end if;
    if payment.transaction_id = movement.id and payment.match_method = 'linked_manual_payment' then
      return jsonb_build_object('id', p_payment, 'replayed', true);
    end if;
  end if;

  if movement.workflow_status = 'posted' then
    select s.remaining into remaining from public.bank_receipt_suspense s where s.transaction_id = movement.id;
  else
    select movement.amount - coalesce(sum(p.montant), 0) into remaining
    from public.invoice_payments p where p.transaction_id = movement.id and p.allocation_status = 'confirmed';
  end if;

  -- Existing manually recorded bank payments need confirmation by the reviewer.
  -- Cash and any payment already posted to the ledger are excluded.
  select coalesce(jsonb_agg(to_jsonb(option_row)), '[]'::jsonb) into options
  from (
    select p.id, p.montant as amount, p.reference, i.invoice_number
    from public.invoice_payments p
    join public.customer_collections c on c.payment_id = p.id
    join public.invoices i on i.id = p.invoice_id
    where p.transaction_id is null and p.allocation_status = 'confirmed'
      and p.payment_type = 'encaissement' and p.match_method = 'manual_payment_entry'
      and p.date_paiement = movement.date and p.montant between 0.01 and remaining
      and i.user_id = movement.user_id and i.dossier_id is not distinct from movement.dossier_id
      and upper(coalesce(i.currency, 'MAD')) = 'MAD'
      and (movement.invoice_id is null or movement.invoice_id = i.id)
      and lower(btrim(coalesce(c.payment_method, ''))) not in ('espèces', 'especes', 'cash')
      and not exists (
        select 1 from public.ecritures_comptables e
        where e.source_id in (c.id, p.id) and e.is_validated
      )
      and (p_payment is null or p.id = p_payment)
    order by p.id
  ) option_row;
  if p_payment is null then return options; end if;
  if jsonb_array_length(options) <> 1 then raise exception 'bank_receipt_payment_link_unavailable'; end if;

  update public.invoice_payments
  set transaction_id = movement.id, bank_line_id = movement.bank_line_id,
      match_method = 'linked_manual_payment', confirmed_at = now(), confirmed_by = actor
  where id = p_payment and transaction_id is null
  returning * into payment;
  if not found then raise exception 'bank_receipt_payment_link_unavailable'; end if;
  update public.transactions set workflow_status = 'matched'
  where id = movement.id and workflow_status = 'imported';
  return jsonb_build_object('id', payment.id, 'amount', payment.montant, 'replayed', false);
end;
$$;
revoke all on function public.link_bank_receipt_payment(uuid, uuid) from public, anon;
grant execute on function public.link_bank_receipt_payment(uuid, uuid) to authenticated;

-- The generic journal reversal cannot restore invoice balances or unwind later allocations.
create function public.guard_bank_receipt_reversal()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  movement public.transactions%rowtype;
begin
  if new.original_type = 'bank_receipt_allocation' then
    raise exception 'bank_receipt_reversal_requires_reconciliation';
  end if;
  if new.original_type <> 'bank' then return new; end if;
  select * into movement from public.transactions where id = new.original_id for update;
  if not found or movement.type <> 'income' then return new; end if;
  if movement.dossier_id is distinct from new.dossier_id or (new.dossier_id is null and not exists (
    select 1 from public.companies where id = new.company_id and user_id = movement.user_id
  )) then return new; end if;
  if exists (
    select 1 from public.invoice_payments
    where transaction_id = movement.id and allocation_status = 'confirmed' and payment_type = 'encaissement'
  ) then raise exception 'bank_receipt_reversal_requires_reconciliation'; end if;
  delete from public.bank_receipt_suspense where transaction_id = movement.id;
  return new;
end;
$$;
revoke all on function public.guard_bank_receipt_reversal() from public, anon, authenticated;
create trigger guard_bank_receipt_reversal
before insert on public.accounting_reversals for each row execute function public.guard_bank_receipt_reversal();

-- The generic journal RPC runs with the caller's privileges. Keep receipt
-- posting on the database path that locks the movement and reads allocations.
create function public.require_bank_receipt_posting()
returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if tg_table_name = 'transactions' then
    if new.type = 'income' and new.workflow_status = 'posted' then
      raise exception 'bank_receipt_posting_required';
    end if;
  elsif new.source_type = 'bank_receipt_allocation' or (new.source_type = 'bank' and exists (
    select 1 from public.transactions where id = new.source_id and type = 'income'
  )) then
    raise exception 'bank_receipt_posting_required';
  end if;
  return new;
end;
$$;
create trigger require_bank_receipt_journal_posting
before insert on public.ecritures_comptables for each row execute function public.require_bank_receipt_posting();
create trigger require_bank_receipt_transaction_posting
before update of workflow_status on public.transactions
for each row when (old.workflow_status is distinct from new.workflow_status) execute function public.require_bank_receipt_posting();

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 179, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at
where public.app_schema_version.version <= excluded.version;
notify pgrst, 'reload schema';
