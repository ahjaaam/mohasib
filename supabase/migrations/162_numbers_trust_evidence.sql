-- Read model only. Roll back after removing consumers:
-- drop function if exists public.finance_trust_evidence(uuid,uuid,date,date);
-- No existing rows are rewritten.
create or replace function public.finance_trust_evidence(
  p_company uuid, p_dossier uuid, p_from date, p_until date
) returns jsonb
language sql stable security definer set search_path = public
as $$
  with scope as (
    select c.id,c.user_id,
      greatest(p_from,c.pilot_go_live_date) as from_day,
      least(p_until,(statement_timestamp() at time zone 'Africa/Casablanca')::date + 1) as until_day,
      coalesce(c.pilot_go_live_date,date '0001-01-01') as cutoff,
      (statement_timestamp() at time zone 'Africa/Casablanca')::date as today,
      case when p_dossier is null then c.accounting_settings else d.accounting_settings end as settings
    from public.companies c
    left join public.dossiers d on d.id=p_dossier and d.fiduciaire_user_id=c.user_id
    where c.id=p_company and (p_dossier is null or d.id is not null)
      and (c.user_id=auth.uid() or auth.role()='service_role')
      and (p_dossier is not null or not exists (
        select 1 from public.companies sibling where sibling.user_id=c.user_id and sibling.id<>c.id
      ))
      and p_from < p_until and p_until-p_from <= 366
  ), documents as (
    select i.id,i.issue_date,i.due_date,i.subtotal,i.tax_amount,i.total,i.discount_amount,i.invoice_type,i.linked_invoice_id,
      i.client_id,upper(coalesce(i.currency,'MAD')) as currency
    from scope s join public.invoices i on i.user_id=s.user_id and i.dossier_id is not distinct from p_dossier
    where i.issue_date>=s.cutoff and i.issue_date<s.until_day
      and i.status::text in ('sent','paid','overdue','partiellement_payee')
      and coalesce(i.invoice_type,'facture') in ('facture','avoir_client')
  ), entries as (
    select e.id,e.date_ecriture,e.source_type,e.source_id,e.compte,e.debit,e.credit
    from scope s join public.ecritures_comptables e
      on e.dossier_id is not distinct from p_dossier and (p_dossier is not null or e.company_id=s.id)
    where e.is_validated and e.date_ecriture>=s.from_day and e.date_ecriture<s.until_day
  ), purchases as (
    select r.id, r.ocr_data->>'date' as purchase_date, r.ocr_data->>'due_date' as due_date,
      coalesce(nullif(r.ocr_data->>'amount_ttc',''),nullif(r.ocr_data->>'amount','')) as total,
      case when r.ocr_data->>'amount_ht' ~ '^-?[0-9]+(\.[0-9]+)?$'
        and coalesce(r.ocr_data->>'commercial_discount_amount','0') ~ '^[0-9]+(\.[0-9]+)?$'
      then ((r.ocr_data->>'amount_ht')::numeric - coalesce((r.ocr_data->>'commercial_discount_amount')::numeric,0))::text
      else r.ocr_data->>'amount_ht' end as ht, coalesce(nullif(r.ocr_data->>'tva_amount',''),'0') as vat
    from scope s join public.receipts r on r.user_id=s.user_id and r.dossier_id is not distinct from p_dossier
    where r.status::text='matched' and r.ocr_data->>'document_type' in ('invoice','receipt')
      and r.ocr_data->>'is_supplier_invoice' is distinct from 'false'
      and upper(coalesce(r.ocr_data->>'currency','MAD'))='MAD'
      and r.ocr_data->>'date'>=s.cutoff::text and r.ocr_data->>'date'<s.until_day::text
  ), movements as (
    select t.id,t.date,t.statement_account_key,upper(coalesce(t.currency,'MAD')) as currency,
      case when t.type::text='expense' then -abs(t.amount) else abs(t.amount) end amount,
      lower(coalesce(t.category,'')) ~ '(transfert interne|virement interne)' as transfer
    from scope s join public.transactions t on t.user_id=s.user_id and t.dossier_id is not distinct from p_dossier
    where t.date>=s.cutoff and t.date<s.until_day and (t.source='bank_import' or t.statement_account_key is not null)
      and t.type::text in ('income','expense')
  ), statements as (
    select b.id,b.closing_date,b.account_key,b.opening_balance,b.closing_balance,b.created_at,
      (select coalesce(sum((row->>'amount')::numeric),0) from jsonb_array_elements(b.rows) row) as movement_net
    from scope s join public.bank_statement_imports b on b.owner_id=s.user_id and b.dossier_id is not distinct from p_dossier
    where b.closing_date>=s.cutoff and b.closing_date<s.until_day
  ), payments as (
    select p.id,p.date_paiement,p.montant,coalesce(i.id,r.id) as document_id,
      case when i.id is null then 'supplier' else 'client' end as kind
    from scope s cross join public.invoice_payments p
    left join documents i on i.id=p.invoice_id and i.currency='MAD' and p.payment_type='encaissement'
    left join purchases r on r.id=p.inbox_item_id and p.payment_type='decaissement'
    where p.allocation_status='confirmed' and p.date_paiement>=s.cutoff and p.date_paiement<s.until_day
      and (i.id is not null or r.id is not null)
  ), collection as (
    select a.id,a.payment_date,a.unallocated_credit from scope s join documents i on i.currency='MAD'
    join public.customer_collections a on a.invoice_id=i.id
    where a.payment_date>=s.cutoff and a.payment_date<s.until_day and a.unallocated_credit>0
  ), refunds as (
    select a.id,a.refund_date,a.amount from scope s join documents i on i.currency='MAD'
    join public.customer_refunds a on a.invoice_id=i.id
    where a.refund_date>=s.cutoff and a.refund_date<s.until_day
  ), supplier_credits as (
    select a.id,a.linked_receipt_id,credit.date,credit.total from scope s cross join purchases r
    join public.avoirs_fournisseurs a on a.linked_receipt_id=r.id
    -- Older installations use date_avoir, montant_ttc and is_booked.
    cross join lateral (select to_jsonb(a) as fields) note
    cross join lateral (
      select coalesce(note.fields->>'date',note.fields->>'date_avoir')::date as date,
        coalesce(note.fields->>'total',note.fields->>'montant_ttc')::numeric as total,
        case when note.fields ? 'statut' then note.fields->>'statut'='comptabilise'
          else note.fields->'is_booked'='true'::jsonb end as booked
    ) credit
    where a.user_id=s.user_id and a.dossier_id is not distinct from p_dossier and credit.booked
      and credit.date>=s.cutoff and credit.date<s.until_day
  ), counts as (
    select (select count(*) from documents)+(select count(*) from entries)+(select count(*) from purchases)
      +(select count(*) from payments)+(select count(*) from movements)+(select count(*) from statements)
      +(select count(*) from collection)+(select count(*) from refunds)+(select count(*) from supplier_credits) as n
  )
  select case when counts.n>25000 then jsonb_build_object('error','scope_too_large','rowCount',counts.n)
    else jsonb_build_object(
    'asOf',statement_timestamp(),'today',s.today,'from',s.from_day,'until',s.until_day,'rowCount',counts.n,
    'accounts',jsonb_build_object('bank',coalesce(s.settings->>'bankAccount','5141'),
      'collectedVat',coalesce(s.settings->>'collectedTvaAccount','4455'),'deductibleVat',coalesce(s.settings->>'recoverableTvaAccount','3455')),
    'invoices',coalesce((select jsonb_agg(jsonb_build_object('id',id,'date',issue_date,'due',due_date,'ht',subtotal::text,
      'vat',coalesce(tax_amount,0)::text,'total',total::text,'discount',coalesce(discount_amount,0)::text,
      'kind',case when invoice_type='avoir_client' then 'credit' else 'invoice' end,'linkedId',linked_invoice_id,
      'clientId',client_id,'currency',currency) order by issue_date,id) from documents),'[]'::jsonb),
    'purchases',coalesce((select jsonb_agg(jsonb_build_object('id',id,'date',purchase_date,'due',due_date,'total',total,'ht',ht,'vat',vat)
      order by purchase_date,id) from purchases),'[]'::jsonb),
    'payments',coalesce((select jsonb_agg(jsonb_build_object('id',id,'date',date_paiement,'amount',montant::text,'documentId',document_id,
      'kind',kind) order by date_paiement,id) from payments),'[]'::jsonb),
    'supplierCredits',coalesce((select jsonb_agg(jsonb_build_object('id',id,'documentId',linked_receipt_id,'date',date,'amount',total::text)
      order by date,id) from supplier_credits),'[]'::jsonb),
    'collections',coalesce((select jsonb_agg(jsonb_build_object('id',id,'date',payment_date,'unallocated',unallocated_credit::text)
      order by payment_date,id) from collection),'[]'::jsonb),
    'refunds',coalesce((select jsonb_agg(jsonb_build_object('id',id,'date',refund_date,'amount',amount::text)
      order by refund_date,id) from refunds),'[]'::jsonb),
    'ledger',coalesce((select jsonb_agg(jsonb_build_object('id',id,'date',date_ecriture,'sourceType',source_type,'sourceId',source_id,
      'account',compte,'debit',coalesce(debit,0)::text,'credit',coalesce(credit,0)::text) order by date_ecriture,id) from entries),'[]'::jsonb),
    'movements',coalesce((select jsonb_agg(jsonb_build_object('id',id,'date',date,'amount',amount::text,
      'currency',currency,'transfer',transfer,'accountKey',statement_account_key) order by date,id) from movements),'[]'::jsonb),
    'statements',coalesce((select jsonb_agg(jsonb_build_object('id',id,'date',closing_date,'opening',opening_balance::text,
      'closing',closing_balance::text,'movementNet',movement_net::text,'accountKey',account_key) order by closing_date,created_at desc,id) from statements),'[]'::jsonb)
  ) end from scope s cross join counts;
$$;

revoke all on function public.finance_trust_evidence(uuid,uuid,date,date) from public, anon;
grant execute on function public.finance_trust_evidence(uuid,uuid,date,date) to authenticated, service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 162, now()) on conflict (singleton) do update set version=greatest(public.app_schema_version.version,excluded.version),applied_at=now();
notify pgrst,'reload schema';
