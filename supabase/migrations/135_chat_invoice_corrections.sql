-- Corrections preserve issued invoices and commit credit note + ledger + receipt together.
alter table public.chat_workflow_actions drop constraint chat_workflow_actions_kind_check;
alter table public.chat_workflow_actions add constraint chat_workflow_actions_kind_check
  check (kind in ('invoice_draft', 'payment_reminder', 'invoice_email', 'record_payment', 'invoice_correction'));
grant execute on function public.finalize_credit_note_accounting_entries(uuid, uuid, text, uuid, jsonb) to service_role;
grant execute on function public.book_accounting_entries(uuid, uuid, text, uuid, jsonb) to service_role;

create function public.confirm_chat_invoice_correction(p_action_id uuid, p_actor_id uuid, p_credit_number text default null, p_entries jsonb default null)
returns jsonb language plpgsql set search_path = public as $$
declare
  a public.chat_workflow_actions%rowtype;
  inv public.invoices%rowtype;
  credit public.invoices%rowtype;
  p jsonb;
  paid numeric;
  credited numeric;
  remaining_value numeric;
  excess numeric;
  today_value date := (now() at time zone 'Africa/Casablanca')::date;
  mode_value text;
  receipt jsonb;
begin
  select * into a from public.chat_workflow_actions where id = p_action_id and actor_id = p_actor_id for update;
  if not found or a.kind <> 'invoice_correction' then raise exception 'correction_action_not_found'; end if;
  if a.status = 'completed' then return to_jsonb(a); end if;
  if a.status not in ('pending', 'processing') then raise exception 'correction_action_replaced'; end if;
  p := a.payload;
  mode_value := p->>'mode';
  select * into inv from public.invoices where id = (p->>'invoice_id')::uuid and user_id = a.owner_id
    and dossier_id is not distinct from a.dossier_id and invoice_type = 'facture' for update;
  if not found or inv.client_id is distinct from (p->>'client_id')::uuid or upper(coalesce(inv.currency, 'MAD')) <> 'MAD' then raise exception 'correction_invoice_unavailable'; end if;
  if not exists (select 1 from public.companies where id = a.company_id and user_id = a.owner_id) then raise exception 'correction_scope_invalid'; end if;
  if inv.updated_at <> (p->>'source_updated_at')::timestamptz or inv.status::text <> p->>'source_status' then raise exception 'correction_source_changed'; end if;
  if (p->>'total')::numeric < 0 or (p->>'total')::numeric <> (p->>'subtotal')::numeric + (p->>'tax_amount')::numeric then raise exception 'correction_amount_invalid'; end if;
  -- Lock existing linked notes, including drafts, against simultaneous issuance.
  perform 1 from public.invoices where linked_invoice_id = inv.id and user_id = a.owner_id
    and dossier_id is not distinct from a.dossier_id for share;
  if exists (select 1 from public.invoice_payments where invoice_id = inv.id and allocation_status = 'confirmed' and payment_type = 'encaissement'
    and (date_paiement > today_value or montant <= 0 or dossier_id is distinct from a.dossier_id or (a.dossier_id is null and company_id is distinct from a.company_id))) then raise exception 'correction_evidence_invalid'; end if;
  select coalesce(sum(montant), 0) into paid from public.invoice_payments where invoice_id = inv.id
    and allocation_status = 'confirmed' and payment_type = 'encaissement' and date_paiement <= today_value;
  if exists (select 1 from public.invoices where linked_invoice_id = inv.id and client_id = inv.client_id and user_id = a.owner_id
    and dossier_id is not distinct from a.dossier_id and invoice_type = 'avoir_client' and status::text in ('sent', 'paid', 'overdue', 'partiellement_payee')
    and issue_date <= today_value and (total < 0 or upper(coalesce(currency, 'MAD')) <> 'MAD')) then raise exception 'correction_evidence_invalid'; end if;
  select coalesce(sum(total), 0) into credited from public.invoices where linked_invoice_id = inv.id and client_id = inv.client_id
    and user_id = a.owner_id and dossier_id is not distinct from a.dossier_id and invoice_type = 'avoir_client'
    and status::text in ('sent', 'paid', 'overdue', 'partiellement_payee') and issue_date <= today_value;
  if paid <> (p->>'received')::numeric or credited <> (p->>'credited_before')::numeric then raise exception 'correction_source_changed'; end if;
  if mode_value = 'draft_update' then
    if inv.status::text <> 'draft' or paid <> 0 or credited <> 0 or exists (select 1 from public.ecritures_comptables where source_id = inv.id and source_type = 'invoice') then raise exception 'correction_draft_not_editable'; end if;
    update public.invoices set items = p->'items', subtotal = (p->>'subtotal')::numeric, tax_rate = (p->>'tax_rate')::numeric,
      tax_amount = (p->>'tax_amount')::numeric, total = (p->>'total')::numeric, due_date = (p->>'due_date')::date,
      vat_treatment = case when (p->>'tax_rate')::numeric = 0 then p->>'vat_treatment' else null end,
      reste_a_payer = (p->>'total')::numeric where id = inv.id;
    receipt := jsonb_build_object('correction_mode', mode_value, 'invoice_id', inv.id, 'original_invoice_id', inv.id, 'number', inv.invoice_number,
      'corrected_total', (p->>'total')::numeric, 'remaining_after', (p->>'total')::numeric, 'completed_at', now());
  elsif mode_value = 'credit_note' then
    if p_entries is null or jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) < 2 then raise exception 'correction_entries_invalid'; end if;
    if (select coalesce(sum((value->>'debit')::numeric), 0) from jsonb_array_elements(p_entries)) <> (p->>'total')::numeric
      or (select coalesce(sum((value->>'credit')::numeric), 0) from jsonb_array_elements(p_entries)) <> (p->>'total')::numeric then raise exception 'correction_entries_invalid'; end if;
    if inv.status::text not in ('sent', 'paid', 'overdue', 'partiellement_payee') or (p->>'total')::numeric <= 0
      or credited + (p->>'total')::numeric > inv.total or nullif(trim(p_credit_number), '') is null then raise exception 'correction_credit_invalid'; end if;
    insert into public.invoices(id, user_id, dossier_id, client_id, invoice_number, invoice_type, status, linked_invoice_id, avoir_reason,
      issue_date, due_date, subtotal, tax_rate, tax_amount, total, currency, vat_treatment, items, notes)
    values (a.id, a.owner_id, a.dossier_id, inv.client_id, p_credit_number, 'avoir_client', 'draft', inv.id, p->>'reason',
      (p->>'issue_date')::date, null, (p->>'subtotal')::numeric, (p->>'tax_rate')::numeric, (p->>'tax_amount')::numeric,
      (p->>'total')::numeric, 'MAD', p->>'vat_treatment', p->'items', 'Correction confirmée dans Mohasib Agent');
    perform public.finalize_credit_note_accounting_entries(case when a.dossier_id is null then a.company_id else null end,
      a.dossier_id, 'avoir_client', a.id, p_entries);
    select * into credit from public.invoices where id = a.id;
    remaining_value := greatest(0, inv.total - paid - credited - credit.total);
    excess := greatest(0, paid + credited + credit.total - inv.total);
    update public.invoices set reste_a_payer = remaining_value,
      status = case when remaining_value = 0 then 'paid'::public.invoice_status when paid > 0 then 'partiellement_payee'::public.invoice_status
        when due_date < today_value then 'overdue'::public.invoice_status else 'sent'::public.invoice_status end where id = inv.id;
    receipt := jsonb_build_object('correction_mode', mode_value, 'invoice_id', credit.id, 'original_invoice_id', inv.id, 'number', credit.invoice_number,
      'corrected_total', inv.total - credited - credit.total, 'remaining_after', remaining_value, 'excess_payment', excess, 'issued', true, 'completed_at', now());
  else raise exception 'correction_mode_invalid'; end if;
  receipt := receipt || jsonb_build_object('href', case when a.dossier_id is null then '/factures/' else '/comptable-pro/dossiers/' || a.dossier_id::text || '/factures/' end || (receipt->>'invoice_id'),
    'pdf_url', '/api/invoices/' || (receipt->>'invoice_id') || '/pdf');
  update public.chat_workflow_actions set status = 'completed', result = receipt, updated_at = now() where id = a.id returning * into a;
  return to_jsonb(a);
end;
$$;
revoke all on function public.confirm_chat_invoice_correction(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.confirm_chat_invoice_correction(uuid, uuid, text, jsonb) to service_role;
insert into public.app_schema_version(singleton, version, applied_at)
values (true, 135, now()) on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
