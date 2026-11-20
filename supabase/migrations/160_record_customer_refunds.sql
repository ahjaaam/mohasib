create table public.customer_refunds (
  id uuid primary key,
  credit_note_id uuid not null references public.invoices(id),
  invoice_id uuid not null references public.invoices(id),
  actor_id uuid not null references auth.users(id),
  amount numeric(12,2) not null check (amount > 0),
  refund_date date not null,
  reference text not null,
  created_at timestamptz not null default now()
);
create index customer_refunds_invoice_idx on public.customer_refunds(invoice_id);
alter table public.customer_refunds enable row level security;
revoke all on public.customer_refunds from public, anon, authenticated;

create function public.record_customer_refund(p_request uuid, p_credit uuid, p_amount numeric, p_date date, p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  today date := (now() at time zone 'Africa/Casablanca')::date;
  credit public.invoices%rowtype;
  inv public.invoices%rowtype;
  prior public.customer_refunds%rowtype;
  company uuid;
  paid numeric;
  refunded numeric;
  refunded_against_note numeric;
begin
  if actor is null or p_request is null or p_amount is null or p_amount not between 0.01 and 9999999999.99
    or round(p_amount,2) <> p_amount or p_date is null or p_date > today
    or p_reference is null or length(btrim(p_reference)) not between 1 and 250
  then raise exception 'refund_invalid'; end if;
  select * into credit from public.invoices where id = p_credit and invoice_type = 'avoir_client';
  if not found then raise exception 'refund_credit_unavailable'; end if;
  select * into inv from public.invoices where id = credit.linked_invoice_id for update;
  if not found or not (actor = inv.user_id or coalesce(public.member_has_permission('accounting','create',inv.user_id,inv.dossier_id),false)) then
    raise exception 'refund_credit_unavailable';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request::text, 160));
  select * into prior from public.customer_refunds where id = p_request;
  if found then
    if prior.actor_id <> actor or prior.credit_note_id <> p_credit or prior.amount <> p_amount
      or prior.refund_date <> p_date or prior.reference <> btrim(p_reference)
    then raise exception 'payment_request_conflict'; end if;
    return jsonb_build_object('id',prior.id,'amount',prior.amount,'replayed',true);
  end if;
  select * into credit from public.invoices where id = p_credit for share;
  if credit.linked_invoice_id is distinct from inv.id
    or credit.client_id is distinct from inv.client_id or credit.user_id is distinct from inv.user_id
    or credit.dossier_id is distinct from inv.dossier_id or credit.status::text not in ('sent','paid','overdue','partiellement_payee')
    or upper(coalesce(credit.currency,'MAD')) <> 'MAD' or upper(coalesce(inv.currency,'MAD')) <> 'MAD'
    or p_date < credit.issue_date
  then raise exception 'refund_credit_unavailable'; end if;
  if inv.dossier_id is null then select id into company from public.companies where user_id = inv.user_id; end if;
  perform public.assert_financial_period_open(company,inv.dossier_id,p_date);
  select coalesce(sum(montant),0) into paid from public.invoice_payments
  where invoice_id = inv.id and allocation_status = 'confirmed' and payment_type = 'encaissement' and date_paiement <= p_date;
  select coalesce(sum(amount),0),coalesce(sum(amount) filter (where credit_note_id=p_credit),0)
    into refunded,refunded_against_note from public.customer_refunds where invoice_id=inv.id;
  if p_amount + refunded_against_note > credit.total
    or p_amount + refunded > greatest(paid - greatest(inv.total - public.finalized_invoice_credits(inv,p_date),0),0)
  then raise exception 'refund_exceeds_available_credit'; end if;
  insert into public.customer_refunds(id,credit_note_id,invoice_id,actor_id,amount,refund_date,reference)
  values(p_request,p_credit,inv.id,actor,p_amount,p_date,btrim(p_reference));
  insert into public.audit_logs(user_id,company_id,dossier_id,action,entity_type,entity_id,new_values)
  values(actor,company,inv.dossier_id,'RECORD_CUSTOMER_REFUND','invoice',inv.id,
    jsonb_build_object('refund_id',p_request,'credit_note_id',p_credit,'amount',p_amount,'date',p_date));
  return jsonb_build_object('id',p_request,'amount',p_amount,'replayed',false);
end;
$$;

revoke all on function public.record_customer_refund(uuid,uuid,numeric,date,text) from public, anon;
grant execute on function public.record_customer_refund(uuid,uuid,numeric,date,text) to authenticated;

insert into public.app_schema_version(singleton,version,applied_at)
values(true,160,now()) on conflict(singleton) do update set version=excluded.version,applied_at=excluded.applied_at;
notify pgrst,'reload schema';
