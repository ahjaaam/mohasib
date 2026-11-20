create table public.customer_collections (
  id uuid primary key,
  invoice_id uuid not null references public.invoices(id),
  actor_id uuid not null references auth.users(id),
  amount numeric(12,2) not null check (amount > 0),
  unallocated_credit numeric(12,2) not null check (unallocated_credit between 0 and amount),
  payment_date date not null,
  payment_method text,
  reference text,
  notes text,
  payment_id uuid references public.invoice_payments(id),
  result jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.customer_collections enable row level security;
revoke all on public.customer_collections from public, anon, authenticated;

create function public.finalized_invoice_credits(p_invoice public.invoices, p_as_of date)
returns numeric
language sql stable
set search_path = public
as $$
  select coalesce(sum(c.total), 0)
  from public.invoices c
  where c.linked_invoice_id = p_invoice.id
    and c.user_id = p_invoice.user_id
    and c.dossier_id is not distinct from p_invoice.dossier_id
    and c.client_id is not distinct from p_invoice.client_id
    and c.invoice_type = 'avoir_client'
    and c.status::text in ('sent', 'paid', 'overdue', 'partiellement_payee')
    and c.issue_date <= p_as_of
    and upper(coalesce(c.currency, 'MAD')) = 'MAD'
    and c.total >= 0;
$$;

create function public.validate_confirmed_customer_collection()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  inv public.invoices%rowtype;
  paid numeric;
  business_day date := (now() at time zone 'Africa/Casablanca')::date;
begin
  if new.invoice_id is null or new.allocation_status <> 'confirmed' or new.payment_type <> 'encaissement' then
    return new;
  end if;
  select * into inv from public.invoices where id = new.invoice_id for update;
  if not found or coalesce(inv.invoice_type, 'facture') <> 'facture'
    or inv.status::text not in ('sent', 'paid', 'overdue', 'partiellement_payee')
    or upper(coalesce(inv.currency, 'MAD')) <> 'MAD'
    or new.date_paiement < inv.issue_date or new.date_paiement > business_day
  then
    raise exception 'payment_invoice_unavailable';
  end if;

  select coalesce(sum(montant), 0) into paid
  from public.invoice_payments
  where invoice_id = inv.id and allocation_status = 'confirmed'
    and payment_type = 'encaissement' and id is distinct from new.id;
  if paid + new.montant > greatest(inv.total - public.finalized_invoice_credits(inv, business_day), 0) then
    raise exception 'payment_exceeds_net_balance';
  end if;
  return new;
end;
$$;

create trigger validate_confirmed_customer_collection_trigger
before insert or update of invoice_id, montant, date_paiement, allocation_status, payment_type
on public.invoice_payments for each row execute function public.validate_confirmed_customer_collection();

create or replace function public.require_invoice_payment_evidence()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  paid numeric;
  summary numeric;
begin
  if coalesce(new.invoice_type, 'facture') <> 'facture' then return new; end if;
  summary := greatest(coalesce(new.montant_recu, 0), coalesce(new.montant_paye, 0));
  if summary > greatest(coalesce(old.montant_recu, 0), coalesce(old.montant_paye, 0))
     or (new.status::text = 'paid' and old.status::text <> 'paid') then
    select coalesce(sum(montant), 0) into paid
    from public.invoice_payments
    where invoice_id = new.id and allocation_status = 'confirmed' and payment_type = 'encaissement';
    if summary > paid or (
      new.status::text = 'paid'
      and paid + public.finalized_invoice_credits(new, (now() at time zone 'Africa/Casablanca')::date) < new.total
    ) then
      raise exception 'confirmed_payment_evidence_required';
    end if;
  end if;
  return new;
end;
$$;

create function public.record_customer_collection(
  p_request_id uuid, p_invoice_id uuid, p_amount numeric, p_payment_date date,
  p_payment_method text, p_reference text, p_notes text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  business_day date := (now() at time zone 'Africa/Casablanca')::date;
  inv public.invoices%rowtype;
  previous public.customer_collections%rowtype;
  payment public.invoice_payments%rowtype;
  company uuid;
  paid numeric;
  remaining numeric;
  applied numeric;
  excess numeric;
  next_status public.invoice_status;
  output jsonb;
begin
  if actor is null or p_request_id is null then raise exception 'payment_request_required'; end if;
  if p_amount is null or p_amount not between 0.01 and 9999999999.99 or round(p_amount, 2) <> p_amount then
    raise exception 'payment_amount_invalid';
  end if;
  if p_payment_date is null or p_payment_date > business_day then raise exception 'payment_date_invalid'; end if;

  select * into inv from public.invoices where id = p_invoice_id for update;
  if not found or not (actor = inv.user_id or coalesce(public.member_has_permission('accounting', 'create', inv.user_id, inv.dossier_id), false)) then
    raise exception 'invoice_not_found_or_out_of_scope';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request_id::text, 152));
  select * into previous from public.customer_collections where id = p_request_id;
  if found then
    if previous.actor_id is distinct from actor or previous.invoice_id is distinct from p_invoice_id
      or previous.amount is distinct from p_amount or previous.payment_date is distinct from p_payment_date
      or previous.payment_method is distinct from nullif(p_payment_method, '')
      or previous.reference is distinct from nullif(p_reference, '')
      or previous.notes is distinct from nullif(p_notes, '') then
      raise exception 'payment_request_conflict';
    end if;
    return previous.result || jsonb_build_object('replayed', true);
  end if;

  if coalesce(inv.invoice_type, 'facture') <> 'facture' or inv.client_id is null
    or inv.status::text not in ('sent', 'paid', 'overdue', 'partiellement_payee')
    or upper(coalesce(inv.currency, 'MAD')) <> 'MAD' or p_payment_date < inv.issue_date
  then
    raise exception 'payment_invoice_unavailable';
  end if;
  if inv.dossier_id is null then
    select id into company from public.companies where user_id = inv.user_id;
    if company is null then raise exception 'invoice_not_found_or_out_of_scope'; end if;
  end if;
  if exists (
    select 1 from public.accounting_periods p
    where p.mois = extract(month from p_payment_date) and p.annee = extract(year from p_payment_date)
      and p.is_locked and not coalesce(p.is_unlocked, false)
      and ((inv.dossier_id is null and p.company_id = company and p.dossier_id is null) or p.dossier_id = inv.dossier_id)
  ) then raise exception 'period_locked'; end if;

  select coalesce(sum(montant), 0) into paid from public.invoice_payments
  where invoice_id = inv.id and allocation_status = 'confirmed' and payment_type = 'encaissement';
  remaining := greatest(inv.total - paid - public.finalized_invoice_credits(inv, business_day), 0);
  applied := least(p_amount, remaining);
  excess := p_amount - applied;
  remaining := remaining - applied;
  next_status := case when remaining = 0 then 'paid'::public.invoice_status else 'partiellement_payee'::public.invoice_status end;

  if applied > 0 then
    insert into public.invoice_payments (
      invoice_id, company_id, dossier_id, montant, date_paiement, mode_paiement, reference, notes,
      payment_type, allocation_status, match_confidence, match_method, confirmed_by, confirmed_at, request_id
    ) values (
      inv.id, company, inv.dossier_id, applied, p_payment_date, nullif(p_payment_method, ''), nullif(p_reference, ''),
      nullif(p_notes, ''), 'encaissement', 'confirmed', 1, 'manual_payment_entry', actor, now(), p_request_id
    ) returning * into payment;
    paid := paid + applied;
    update public.invoices
    set montant_recu = paid, montant_paye = paid, reste_a_payer = remaining, status = next_status,
      payment_method = nullif(p_payment_method, ''), payment_reference = nullif(p_reference, ''),
      paiements = coalesce(paiements, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
        'date', p_payment_date, 'montant', applied, 'mode', nullif(p_payment_method, ''), 'note', nullif(p_notes, '')
      ))
    where id = inv.id;
  end if;

  output := jsonb_build_object(
    'collection_id', p_request_id, 'received', p_amount, 'unallocated_credit', excess,
    'payment', case when applied > 0 then to_jsonb(payment) else null end,
    'invoice', jsonb_build_object('id', inv.id, 'montant_recu', paid, 'montant_paye', paid,
      'reste_a_payer', remaining, 'status', case when applied > 0 then next_status else inv.status end)
  );
  insert into public.customer_collections (
    id, invoice_id, actor_id, amount, unallocated_credit, payment_date, payment_method, reference, notes, payment_id, result
  ) values (
    p_request_id, inv.id, actor, p_amount, excess, p_payment_date, nullif(p_payment_method, ''),
    nullif(p_reference, ''), nullif(p_notes, ''), payment.id, output
  );
  return output;
end;
$$;

revoke all on function public.record_customer_collection(uuid, uuid, numeric, date, text, text, text) from public, anon;
grant execute on function public.record_customer_collection(uuid, uuid, numeric, date, text, text, text) to authenticated;
revoke execute on function public.record_invoice_payment(uuid, numeric, date, text, text, text) from authenticated;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 152, now()) on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
