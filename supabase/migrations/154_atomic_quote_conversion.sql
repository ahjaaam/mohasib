create function public.convert_accepted_quote(
  p_quote_id uuid, p_revision timestamptz, p_invoice_id uuid, p_invoice_number text,
  p_issue_date date, p_due_date date, p_company_id uuid, p_dossier_id uuid, p_entries jsonb
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  quote public.invoices%rowtype;
  invoice public.invoices%rowtype;
begin
  select * into quote from public.invoices where id = p_quote_id for update;
  if not found or quote.invoice_type <> 'devis' or quote.dossier_id is distinct from p_dossier_id
    or not (coalesce(auth.uid() = quote.user_id, false) or coalesce(public.member_has_permission('invoice', 'create', quote.user_id, quote.dossier_id), false))
    or not (coalesce(auth.uid() = quote.user_id, false) or coalesce(public.member_has_permission('accounting', 'create', quote.user_id, quote.dossier_id), false))
  then raise exception 'quote_unavailable'; end if;

  if quote.converted_to_invoice_id is not null then
    select * into invoice from public.invoices where id = quote.converted_to_invoice_id
      and dossier_id is not distinct from quote.dossier_id and user_id = quote.user_id;
    if not found or invoice.invoice_type <> 'facture' then raise exception 'quote_conversion_inconsistent'; end if;
    return jsonb_build_object('invoice_id', invoice.id, 'invoice_number', invoice.invoice_number, 'replayed', true);
  end if;

  if quote.devis_status is distinct from 'accepté' then raise exception 'quote_not_accepted'; end if;
  if quote.updated_at is distinct from p_revision then raise exception 'quote_changed'; end if;
  if upper(coalesce(quote.currency, 'MAD')) <> 'MAD' then raise exception 'quote_currency_invalid'; end if;
  if p_issue_date is distinct from (now() at time zone 'Africa/Casablanca')::date
    or p_due_date is null or p_due_date < p_issue_date
  then raise exception 'quote_conversion_dates_invalid'; end if;

  if exists (
    select 1 from public.accounting_periods p
    where p.mois = extract(month from p_issue_date) and p.annee = extract(year from p_issue_date)
      and p.is_locked and not coalesce(p.is_unlocked, false)
      and ((p_dossier_id is null and p.company_id = p_company_id and p.dossier_id is null) or p.dossier_id = p_dossier_id)
  ) then raise exception 'period_locked'; end if;

  insert into public.invoices (
    id, user_id, dossier_id, client_id, invoice_number, invoice_type, status, issue_date, due_date,
    subtotal, tax_rate, tax_amount, total, currency, notes, items, vat_treatment, payment_method,
    discount_type, discount_mode, discount_value, discount_amount
  ) values (
    p_invoice_id, quote.user_id, quote.dossier_id, quote.client_id, p_invoice_number, 'facture', 'draft',
    p_issue_date, p_due_date, quote.subtotal, quote.tax_rate, quote.tax_amount, quote.total, 'MAD',
    coalesce(quote.devis_notes, quote.notes), quote.items, quote.vat_treatment, quote.payment_method,
    quote.discount_type, quote.discount_mode, quote.discount_value, quote.discount_amount
  ) returning * into invoice;

  perform public.finalize_invoice_accounting_entries(p_company_id, p_dossier_id, 'invoice', invoice.id, p_entries);
  update public.invoices set converted_to_invoice_id = invoice.id where id = quote.id;
  if not found then raise exception 'quote_conversion_link_failed'; end if;

  return jsonb_build_object('invoice_id', invoice.id, 'invoice_number', invoice.invoice_number, 'replayed', false);
end;
$$;

revoke all on function public.convert_accepted_quote(uuid, timestamptz, uuid, text, date, date, uuid, uuid, jsonb) from public, anon;
grant execute on function public.convert_accepted_quote(uuid, timestamptz, uuid, text, date, date, uuid, uuid, jsonb) to authenticated;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 154, now()) on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
