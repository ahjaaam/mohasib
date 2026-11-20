create table public.bank_allocation_requests (
  id uuid primary key,
  actor_id uuid not null references auth.users(id),
  transaction_id uuid not null references public.transactions(id),
  allocations jsonb not null,
  match_method text not null,
  result jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.bank_allocation_requests enable row level security;
revoke all on public.bank_allocation_requests from public, anon, authenticated;

create function public.confirm_payment_allocations(
  p_transaction_id uuid,
  p_allocations jsonb,
  p_match_method text,
  p_request_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  transaction_row public.transactions%rowtype;
  invoice_row public.invoices%rowtype;
  receipt_row public.receipts%rowtype;
  allocation jsonb;
  document_type text;
  document_id uuid;
  allocation_amount numeric;
  requested_total numeric;
  existing_total numeric;
  document_paid numeric;
  document_total numeric;
  company_id_value uuid;
  payment_id uuid;
  actor uuid := auth.uid();
  business_day date := (now() at time zone 'Africa/Casablanca')::date;
  previous public.bank_allocation_requests%rowtype;
  result jsonb;
  result_rows jsonb := '[]'::jsonb;
begin
  if actor is null or p_request_id is null then raise exception 'payment_request_required'; end if;
  if jsonb_typeof(p_allocations) is distinct from 'array' or jsonb_array_length(p_allocations) = 0 then
    raise exception 'allocation_list_required';
  end if;

  select *
  into transaction_row
  from public.transactions
  where id = p_transaction_id
  for update;

  if not found or not (actor = transaction_row.user_id or coalesce(public.member_has_permission('accounting', 'create', transaction_row.user_id, transaction_row.dossier_id), false)) then
    raise exception 'transaction_not_found';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 153));
  select * into previous from public.bank_allocation_requests where id = p_request_id;
  if found then
    if previous.actor_id is distinct from actor or previous.transaction_id is distinct from p_transaction_id
      or previous.allocations is distinct from p_allocations or previous.match_method is distinct from p_match_method then
      raise exception 'payment_request_conflict';
    end if;
    return previous.result || jsonb_build_object('replayed', true);
  end if;
  if upper(coalesce(transaction_row.currency, 'MAD')) <> 'MAD' or transaction_row.date > business_day then
    raise exception 'allocation_currency_or_date_invalid';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_allocations) as item(value)
    group by value->>'document_type', value->>'document_id'
    having count(*) > 1
  ) then
    raise exception 'duplicate_document_allocation';
  end if;

  select coalesce(sum((value->>'amount')::numeric), 0)
  into requested_total
  from jsonb_array_elements(p_allocations) as item(value);

  if requested_total <= 0 then
    raise exception 'allocation_amount_invalid';
  end if;

  select coalesce(sum(montant), 0)
  into existing_total
  from public.invoice_payments
  where transaction_id = p_transaction_id
    and allocation_status = 'confirmed';

  if existing_total + requested_total > abs(transaction_row.amount) then
    raise exception 'allocation_exceeds_transaction';
  end if;

  if transaction_row.dossier_id is null then
    select id
    into company_id_value
    from public.companies
    where user_id = transaction_row.user_id
    order by created_at
    limit 1;
  end if;

  if exists (
    select 1 from public.accounting_periods p
    where p.mois = extract(month from transaction_row.date) and p.annee = extract(year from transaction_row.date)
      and p.is_locked and not coalesce(p.is_unlocked, false)
      and ((transaction_row.dossier_id is null and p.company_id = company_id_value and p.dossier_id is null)
        or p.dossier_id = transaction_row.dossier_id)
  ) then raise exception 'period_locked'; end if;

  for allocation in
    select value from jsonb_array_elements(p_allocations) as item(value)
    order by value->>'document_type', value->>'document_id'
  loop
    document_type := allocation->>'document_type';
    document_id := (allocation->>'document_id')::uuid;
    allocation_amount := (allocation->>'amount')::numeric;

    if allocation_amount is null or allocation_amount not between 0.01 and 9999999999.99
      or round(allocation_amount, 2) <> allocation_amount then
      raise exception 'allocation_amount_invalid';
    end if;

    if document_type = 'client_invoice' then
      if transaction_row.type <> 'income' then
        raise exception 'client_invoice_requires_income';
      end if;

      select *
      into invoice_row
      from public.invoices
      where id = document_id
      for update;

      if not found
         or invoice_row.dossier_id is distinct from transaction_row.dossier_id
         or invoice_row.user_id <> transaction_row.user_id then
        raise exception 'invoice_not_found_or_out_of_scope';
      end if;

      select coalesce(sum(montant), 0) into document_paid from public.invoice_payments
      where invoice_id = invoice_row.id and allocation_status = 'confirmed' and payment_type = 'encaissement';
      document_total := greatest(invoice_row.total - public.finalized_invoice_credits(invoice_row, business_day), 0);
      if document_paid + allocation_amount > document_total then
        raise exception 'allocation_exceeds_document';
      end if;

      insert into public.invoice_payments (
        invoice_id, company_id, dossier_id, montant, date_paiement,
        mode_paiement, reference, payment_type, transaction_id, bank_line_id,
        allocation_status, match_confidence, match_method, match_evidence,
        confirmed_by, confirmed_at
      ) values (
        invoice_row.id, company_id_value, transaction_row.dossier_id,
        allocation_amount, transaction_row.date, transaction_row.payment_method,
        coalesce(transaction_row.bank_reference, transaction_row.reference),
        'encaissement', transaction_row.id, transaction_row.bank_line_id,
        'confirmed', 1, coalesce(p_match_method, 'manual'),
        jsonb_build_object('transaction_description', transaction_row.description),
        auth.uid(), now()
      )
      returning id into payment_id;

      document_paid := document_paid + allocation_amount;
      update public.invoices
      set montant_recu = document_paid, montant_paye = document_paid,
          reste_a_payer = document_total - document_paid,
          paiements = coalesce(paiements, '[]'::jsonb) || jsonb_build_array(
            jsonb_build_object(
              'date', transaction_row.date,
              'montant', allocation_amount,
              'mode', coalesce(transaction_row.payment_method, 'Virement'),
              'note', 'Affectation depuis la transaction ' || transaction_row.description
            )
          )
      where id = invoice_row.id;

      if document_paid >= document_total then
        update public.invoices
        set status = 'paid'
        where id = invoice_row.id;
      else
        -- Dynamic SQL avoids using the enum value in the same migration
        -- transaction that introduces it.
        execute
          'update public.invoices set status = ''partiellement_payee'' where id = $1'
          using invoice_row.id;
      end if;

      result_rows := result_rows || jsonb_build_array(
        jsonb_build_object(
          'id', payment_id,
          'document_type', document_type,
          'document_id', document_id,
          'amount', allocation_amount
        )
      );
    elsif document_type = 'supplier_document' then
      if transaction_row.type <> 'expense' then
        raise exception 'supplier_document_requires_expense';
      end if;

      select *
      into receipt_row
      from public.receipts
      where id = document_id
      for update;

      if not found
         or receipt_row.dossier_id is distinct from transaction_row.dossier_id
         or receipt_row.user_id <> transaction_row.user_id then
        raise exception 'supplier_document_not_found_or_out_of_scope';
      end if;

      select coalesce(sum(montant), 0) into document_paid from public.invoice_payments
      where inbox_item_id = receipt_row.id and allocation_status = 'confirmed' and payment_type = 'decaissement';
      document_total := abs(coalesce((receipt_row.ocr_data->>'amount')::numeric, 0));
      if document_total <= 0 then
        raise exception 'supplier_document_amount_missing';
      end if;
      if document_paid + allocation_amount > document_total then
        raise exception 'allocation_exceeds_document';
      end if;

      insert into public.invoice_payments (
        inbox_item_id, company_id, dossier_id, montant, date_paiement,
        mode_paiement, reference, payment_type, transaction_id, bank_line_id,
        allocation_status, match_confidence, match_method, match_evidence,
        confirmed_by, confirmed_at
      ) values (
        receipt_row.id, company_id_value, transaction_row.dossier_id,
        allocation_amount, transaction_row.date, transaction_row.payment_method,
        coalesce(transaction_row.bank_reference, transaction_row.reference),
        'decaissement', transaction_row.id, transaction_row.bank_line_id,
        'confirmed', 1, coalesce(p_match_method, 'manual'),
        jsonb_build_object('transaction_description', transaction_row.description),
        auth.uid(), now()
      )
      returning id into payment_id;

      document_paid := document_paid + allocation_amount;
      update public.receipts
      set ocr_data = coalesce(ocr_data, '{}'::jsonb) || jsonb_build_object(
        'montant_paye', document_paid,
        'payment_status', case
          when document_paid >= document_total then 'paid'
          else 'partial'
        end
      )
      where id = receipt_row.id;

      result_rows := result_rows || jsonb_build_array(
        jsonb_build_object(
          'id', payment_id,
          'document_type', document_type,
          'document_id', document_id,
          'amount', allocation_amount
        )
      );
    else
      raise exception 'unsupported_document_type';
    end if;
  end loop;

  result := jsonb_build_object(
    'transaction_id', transaction_row.id,
    'allocated_total', existing_total + requested_total,
    'transaction_amount', abs(transaction_row.amount),
    'allocations', result_rows
  );
  update public.transactions set workflow_status = 'matched'
  where id = transaction_row.id and workflow_status = 'imported';
  insert into public.bank_allocation_requests (id, actor_id, transaction_id, allocations, match_method, result)
  values (p_request_id, actor, transaction_row.id, p_allocations, p_match_method, result);
  return result;
end;
$$;

create or replace function public.record_supplier_payment(
  p_receipt_id uuid,
  p_amount numeric,
  p_payment_date date,
  p_payment_method text default null,
  p_reference text default null,
  p_notes text default null,
  p_request_id uuid default null
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  receipt_row public.receipts%rowtype;
  existing_payment public.invoice_payments%rowtype;
  payment_row public.invoice_payments%rowtype;
  company_id_value uuid;
  existing_paid numeric;
  new_paid numeric;
  document_total numeric;
begin
  if p_request_id is null then raise exception 'payment_request_required'; end if;
  if p_amount is null or p_amount not between 0.01 and 9999999999.99 or round(p_amount, 2) <> p_amount then
    raise exception 'payment_amount_invalid';
  end if;
  if p_payment_date is null or p_payment_date > (now() at time zone 'Africa/Casablanca')::date then
    raise exception 'payment_date_required';
  end if;

  select *
  into receipt_row
  from public.receipts
  where id = p_receipt_id
  for update;

  if not found then
    raise exception 'supplier_document_not_found_or_out_of_scope';
  end if;

  if p_request_id is not null then
    select *
    into existing_payment
    from public.invoice_payments
    where request_id = p_request_id;

    if found then
      if existing_payment.inbox_item_id is distinct from p_receipt_id
         or existing_payment.montant is distinct from p_amount
         or existing_payment.date_paiement is distinct from p_payment_date
         or existing_payment.mode_paiement is distinct from nullif(p_payment_method, '')
         or existing_payment.reference is distinct from nullif(p_reference, '')
         or existing_payment.notes is distinct from nullif(p_notes, '') then
        raise exception 'payment_request_conflict';
      end if;
      return jsonb_build_object(
        'payment', to_jsonb(existing_payment),
        'receipt', jsonb_build_object(
          'id', receipt_row.id,
          'montant_paye', coalesce((receipt_row.ocr_data->>'montant_paye')::numeric, 0),
          'payment_status', receipt_row.ocr_data->>'payment_status'
        ),
        'replayed', true
      );
    end if;
  end if;

  if receipt_row.dossier_id is null then
    select company.id
    into company_id_value
    from public.companies company
    where company.user_id = receipt_row.user_id
    order by company.created_at
    limit 1;

    if company_id_value is null then
      raise exception 'supplier_payment_company_missing';
    end if;
  end if;

  if exists (
    select 1
    from public.accounting_periods period
    where period.mois = extract(month from p_payment_date)::integer
      and period.annee = extract(year from p_payment_date)::integer
      and period.is_locked = true
      and coalesce(period.is_unlocked, false) = false
      and (
        (receipt_row.dossier_id is null and period.company_id = company_id_value)
        or (receipt_row.dossier_id is not null and period.dossier_id = receipt_row.dossier_id)
      )
  ) then
    raise exception 'period_locked';
  end if;

  document_total := abs(coalesce(nullif(receipt_row.ocr_data->>'amount', '')::numeric, 0));
  if document_total <= 0 then
    raise exception 'supplier_document_amount_missing';
  end if;

  select coalesce(sum(payment.montant), 0)
  into existing_paid
  from public.invoice_payments payment
  where payment.inbox_item_id = p_receipt_id
    and payment.allocation_status = 'confirmed'
    and payment.payment_type = 'decaissement';

  if existing_paid + p_amount > document_total then
    raise exception 'payment_exceeds_supplier_balance';
  end if;

  insert into public.invoice_payments (
    invoice_id, inbox_item_id, company_id, dossier_id, montant,
    date_paiement, mode_paiement, reference, notes, payment_type,
    allocation_status, match_confidence, match_method, match_evidence,
    confirmed_by, confirmed_at, request_id
  ) values (
    null, receipt_row.id, company_id_value, receipt_row.dossier_id, p_amount,
    p_payment_date, nullif(p_payment_method, ''), nullif(p_reference, ''),
    nullif(p_notes, ''), 'decaissement', 'confirmed', 1,
    'manual_payment_entry', jsonb_build_object('source', 'supplier_payment_form'),
    auth.uid(), now(), p_request_id
  )
  returning * into payment_row;

  new_paid := existing_paid + p_amount;
  update public.receipts
  set ocr_data = coalesce(ocr_data, '{}'::jsonb) || jsonb_build_object(
    'montant_paye', new_paid,
    'payment_status', case
      when new_paid >= document_total then 'paid'
      else 'partial'
    end
  )
  where id = receipt_row.id;

  return jsonb_build_object(
    'payment', to_jsonb(payment_row),
    'receipt', jsonb_build_object(
      'id', receipt_row.id,
      'montant_paye', new_paid,
      'payment_status', case
        when new_paid >= document_total then 'paid'
        else 'partial'
      end
    ),
    'replayed', false
  );
end;
$$;

revoke all on function public.confirm_payment_allocations(uuid, jsonb, text, uuid) from public, anon;
grant execute on function public.confirm_payment_allocations(uuid, jsonb, text, uuid) to authenticated;
revoke execute on function public.confirm_payment_allocations(uuid, jsonb, text) from authenticated;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 153, now()) on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
