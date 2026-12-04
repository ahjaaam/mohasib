create or replace function public.workspace_financial_statements(
  p_company uuid, p_start date, p_end date, p_account text default null, p_offset integer default 0
)
returns jsonb
language sql stable security invoker set search_path = public as $$
  with scope as (
    select id, raison_sociale, pilot_go_live_date
    from public.companies
    where id = p_company and is_suspended is not true
      and p_end >= p_start
      and p_end < (p_start + interval '1 year')::date
      and p_end <= (statement_timestamp() at time zone 'Africa/Casablanca')::date
  ), periods as (
    select v.key, v.start_day, v.end_day, s.id, s.pilot_go_live_date
    from scope s cross join lateral (values
      ('current', p_start, p_end),
      ('previousCpc', (p_start - interval '1 year')::date, (p_end - interval '1 year')::date),
      ('previousBalance', (p_start - interval '1 year')::date, p_start - 1)
    ) v(key, start_day, end_day)
  ), entries as (
    select p.key, e.company_id, e.id, e.date_ecriture, e.journal, e.numero_piece, e.libelle,
      e.compte, e.compte_label, e.debit, e.credit, e.is_validated
    from periods p
    join public.ecritures_comptables e on e.company_id = p.id
      and e.dossier_id is null
      and e.date_ecriture between greatest(p.start_day, p.pilot_go_live_date) and p.end_day
  ), accounts as (
    select e.key, e.compte as code, coalesce(a.label, max(nullif(btrim(e.compte_label), ''))) as label,
      coalesce(sum(e.debit), 0)::text as debit, coalesce(sum(e.credit), 0)::text as credit,
      coalesce(sum(coalesce(e.debit, 0) - coalesce(e.credit, 0)) filter (
        where e.compte like '119%' and e.journal = 'AN' and e.date_ecriture = p.start_day
      ), 0)::text as "openingNetDebit",
      count(*) as lines
    from entries e
    join periods p on p.key = e.key
    left join public.workspace_pcge_accounts a on a.company_id = e.company_id and a.code = e.compte
    where e.is_validated is true
    group by e.key, e.compte, a.label
  ), reports as (
    select p.key, jsonb_build_object(
      'start', p.start_day, 'end', p.end_day,
      'partialHistory', coalesce(p.pilot_go_live_date > p.start_day, false),
      'openingLines', (select count(*) from entries e where e.key = p.key and e.is_validated is true
        and e.date_ecriture = p.start_day and e.journal = 'AN' and e.compte ~ '^[1-5]'),
      'pendingLines', (select count(*) from entries e where e.key = p.key and e.is_validated is not true),
      'accounts', coalesce((select jsonb_agg(to_jsonb(a) - 'key' order by a.code) from accounts a where a.key = p.key), '[]'::jsonb)
    ) as report
    from periods p
  ), evidence as (
    select e.id, e.date_ecriture as date, e.journal, e.numero_piece as piece, e.libelle as label,
      coalesce(e.debit, 0)::text as debit, coalesce(e.credit, 0)::text as credit
    from entries e where e.key = 'current' and e.compte = p_account and e.is_validated is true
    order by e.date_ecriture, e.id limit 100 offset greatest(0, p_offset)
  )
  select jsonb_object_agg(key, report) || jsonb_build_object(
    'companyName', (select raison_sociale from scope),
    'evidence', coalesce((select jsonb_agg(to_jsonb(e) order by e.date, e.id) from evidence e), '[]'::jsonb)
  ) from reports;
$$;

-- Serialize the revision check and posting against edits of the same draft.
create function public.finalize_invoice_revision(
  p_company_id uuid, p_dossier_id uuid, p_source_type text, p_source_id uuid,
  p_entries jsonb, p_revision timestamptz
) returns boolean
language plpgsql security invoker set search_path = public as $$
declare
  invoice public.invoices%rowtype;
begin
  select * into invoice from public.invoices where id = p_source_id for update;
  if not found or invoice.dossier_id is distinct from p_dossier_id then
    raise exception 'invoice_not_found_or_out_of_scope';
  end if;
  if p_revision is null or invoice.updated_at is distinct from p_revision then
    raise exception 'invoice_revision_changed';
  end if;
  if p_source_type = 'invoice' and coalesce(invoice.invoice_type, 'facture') = 'facture' then
    return public.finalize_invoice_accounting_entries(p_company_id, p_dossier_id, p_source_type, p_source_id, p_entries);
  end if;
  if p_source_type = 'avoir_client' and invoice.invoice_type = 'avoir_client' then
    return public.finalize_credit_note_accounting_entries(p_company_id, p_dossier_id, p_source_type, p_source_id, p_entries);
  end if;
  raise exception 'invoice_finalize_source_invalid';
end;
$$;
revoke all on function public.finalize_invoice_revision(uuid, uuid, text, uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.finalize_invoice_revision(uuid, uuid, text, uuid, jsonb, timestamptz) to authenticated, service_role;

-- A physical cash receipt has its own evidence. Bank receipts are recorded
-- through bank movement review so a manual collection does not duplicate them.
create function public.post_cash_customer_collection()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  invoice public.invoices%rowtype;
  company uuid;
  receivable text;
  receivable_count integer;
  applied numeric := new.amount - new.unallocated_credit;
  common jsonb;
  lines jsonb;
begin
  if lower(btrim(coalesce(new.payment_method, ''))) not in ('espèces', 'especes', 'cash') then
    return new;
  end if;

  select * into strict invoice from public.invoices where id = new.invoice_id;
  if invoice.dossier_id is null then
    select id into strict company from public.companies where user_id = invoice.user_id;
  end if;

  select count(distinct e.compte), min(e.compte) into receivable_count, receivable
  from public.ecritures_comptables e
  where e.company_id is not distinct from company
    and e.dossier_id is not distinct from invoice.dossier_id
    and e.source_type = 'invoice' and e.source_id = invoice.id
    and e.is_validated is true and not e.is_rounding_residual and e.debit > 0 and e.compte like '3%';
  if receivable_count <> 1 then
    raise exception 'cash_settlement_invoice_posting_required';
  end if;

  common := jsonb_build_object(
    'journal', 'CA', 'date_ecriture', new.payment_date, 'numero_piece', invoice.invoice_number,
    'libelle', 'Encaissement en espèces — ' || invoice.invoice_number,
    'source_type', 'customer_cash_collection', 'source_id', new.id
  );
  lines := jsonb_build_array(common || jsonb_build_object(
    'compte', '5161', 'compte_label', 'Caisse', 'debit', new.amount, 'credit', 0
  ));
  if applied > 0 then
    lines := lines || jsonb_build_array(common || jsonb_build_object(
      'compte', receivable, 'compte_label', 'Clients', 'debit', 0, 'credit', applied
    ));
  end if;
  if new.unallocated_credit > 0 then
    lines := lines || jsonb_build_array(common || jsonb_build_object(
      'compte', '4421', 'compte_label', 'Avances et acomptes clients', 'debit', 0, 'credit', new.unallocated_credit
    ));
  end if;

  if not public.book_accounting_entries(company, invoice.dossier_id, 'customer_cash_collection', new.id, lines) then
    raise exception 'cash_settlement_already_posted';
  end if;
  return new;
end;
$$;
revoke all on function public.post_cash_customer_collection() from public, anon, authenticated;
create trigger post_cash_customer_collection
after insert on public.customer_collections
for each row execute function public.post_cash_customer_collection();

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 178, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at
where public.app_schema_version.version <= excluded.version;

notify pgrst, 'reload schema';
