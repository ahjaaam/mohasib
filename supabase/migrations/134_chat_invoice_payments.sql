-- Review in chat, then commit the payment and receipt in one transaction.
alter table public.chat_workflow_actions drop constraint chat_workflow_actions_kind_check;
alter table public.chat_workflow_actions add constraint chat_workflow_actions_kind_check
  check (kind in ('invoice_draft', 'payment_reminder', 'invoice_email', 'record_payment'));

grant execute on function public.record_invoice_payment(uuid, numeric, date, text, text, text) to service_role;

create function public.confirm_chat_invoice_payment(p_action_id uuid, p_actor_id uuid)
returns jsonb language plpgsql set search_path = public as $$
declare
  a public.chat_workflow_actions%rowtype;
  inv public.invoices%rowtype;
  amount_value numeric;
  payment_day date;
  today_value date := (now() at time zone 'Africa/Casablanca')::date;
  paid numeric;
  credited numeric;
  remaining_value numeric;
  recorded jsonb;
  receipt jsonb;
begin
  select * into a from public.chat_workflow_actions where id = p_action_id and actor_id = p_actor_id for update;
  if not found or a.kind <> 'record_payment' then raise exception 'payment_action_not_found'; end if;
  if a.status = 'completed' then return to_jsonb(a); end if;
  if a.status not in ('pending', 'processing') then raise exception 'payment_action_replaced'; end if;
  amount_value := (a.payload->>'amount')::numeric;
  payment_day := (a.payload->>'payment_date')::date;
  if amount_value is null or amount_value <= 0 or round(amount_value, 2) <> amount_value then raise exception 'payment_amount_invalid'; end if;
  if payment_day is null or payment_day > today_value then raise exception 'payment_date_invalid'; end if;
  select * into inv from public.invoices where id = (a.payload->>'invoice_id')::uuid
    and user_id = a.owner_id and dossier_id is not distinct from a.dossier_id for update;
  if not found or inv.invoice_type <> 'facture' or inv.client_id is distinct from (a.payload->>'client_id')::uuid
    or inv.status::text not in ('sent', 'paid', 'overdue', 'partiellement_payee') or inv.issue_date > today_value
    or upper(coalesce(inv.currency, 'MAD')) <> 'MAD' then raise exception 'payment_invoice_unavailable'; end if;
  if not exists (select 1 from public.companies where id = a.company_id and user_id = a.owner_id) then raise exception 'payment_scope_invalid'; end if;
  perform 1 from public.accounting_periods where mois = extract(month from payment_day) and annee = extract(year from payment_day)
    and ((a.dossier_id is null and company_id = a.company_id and dossier_id is null) or dossier_id = a.dossier_id) for share;
  if exists (select 1 from public.accounting_periods where mois = extract(month from payment_day) and annee = extract(year from payment_day)
    and is_locked = true and ((a.dossier_id is null and company_id = a.company_id and dossier_id is null) or dossier_id = a.dossier_id)) then raise exception 'payment_period_locked'; end if;
  if exists (select 1 from public.invoice_payments where invoice_id = inv.id and allocation_status = 'confirmed' and payment_type = 'encaissement'
    and (date_paiement > today_value or montant <= 0 or dossier_id is distinct from a.dossier_id
      or (a.dossier_id is null and company_id is distinct from a.company_id))) then raise exception 'payment_evidence_invalid'; end if;
  select coalesce(sum(montant), 0) into paid from public.invoice_payments
    where invoice_id = inv.id and allocation_status = 'confirmed' and payment_type = 'encaissement'
    and date_paiement <= today_value and dossier_id is not distinct from a.dossier_id
    and (a.dossier_id is not null or company_id = a.company_id);
  if exists (select 1 from public.invoices where linked_invoice_id = inv.id and client_id = inv.client_id
      and user_id = a.owner_id and dossier_id is not distinct from a.dossier_id and invoice_type = 'avoir_client'
      and status::text in ('sent', 'paid', 'overdue', 'partiellement_payee') and issue_date <= today_value
      and (upper(coalesce(currency, 'MAD')) <> 'MAD' or total < 0)) then raise exception 'payment_credit_invalid'; end if;
  select coalesce(sum(round(total, 2)), 0) into credited from public.invoices
    where linked_invoice_id = inv.id and client_id = inv.client_id and user_id = a.owner_id
    and dossier_id is not distinct from a.dossier_id and invoice_type = 'avoir_client'
    and status::text in ('sent', 'paid', 'overdue', 'partiellement_payee') and issue_date <= today_value;
  remaining_value := greatest(0, round(inv.total, 2) - paid - credited);
  if remaining_value <> (a.payload->>'remaining_before')::numeric then raise exception 'payment_balance_changed'; end if;
  if amount_value > remaining_value then raise exception 'payment_exceeds_invoice_balance'; end if;
  -- Reuse the existing manual payment engine. The outer transaction guarantees
  -- that a lost HTTP response cannot produce a second payment on retry.
  recorded := public.record_invoice_payment(inv.id, amount_value, payment_day,
    a.payload->>'payment_method', a.payload->>'reference', a.payload->>'notes');
  update public.invoice_payments set request_id = a.id, confirmed_by = a.actor_id,
    match_method = 'chat_payment_confirmation', match_evidence = jsonb_build_object('source', 'chat', 'action_id', a.id)
    where id = (recorded->'payment'->>'id')::uuid;
  remaining_value := greatest(0, remaining_value - amount_value);
  update public.invoices set reste_a_payer = remaining_value,
    status = case when remaining_value = 0 then 'paid'::public.invoice_status else 'partiellement_payee'::public.invoice_status end
    where id = inv.id;
  receipt := jsonb_build_object('invoice_id', inv.id, 'number', inv.invoice_number,
    'payment_id', recorded->'payment'->>'id', 'amount', amount_value, 'received_after', paid + amount_value,
    'credited', credited, 'remaining_after', remaining_value,
    'invoice_status', case when remaining_value = 0 then 'paid' else 'partiellement_payee' end,
    'href', case when a.dossier_id is null then '/factures/' || inv.id::text else '/comptable-pro/dossiers/' || a.dossier_id::text || '/factures/' || inv.id::text end,
    'completed_at', now());
  update public.chat_workflow_actions set status = 'completed', result = receipt, updated_at = now() where id = a.id returning * into a;
  return to_jsonb(a);
end;
$$;
revoke all on function public.confirm_chat_invoice_payment(uuid, uuid) from public, anon, authenticated;
grant execute on function public.confirm_chat_invoice_payment(uuid, uuid) to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 134, now()) on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
