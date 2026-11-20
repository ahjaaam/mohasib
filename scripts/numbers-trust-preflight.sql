-- Run as a read-only maintenance role on the target BEFORE applying pending accounting guards.
-- psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f scripts/numbers-trust-preflight.sql
-- Output is identifiers, dates and residuals. No repair or historical rewrite is performed.
begin transaction read only;
set local statement_timeout = '60s';

-- 1. Posted batches that fail conservation or contain invalid line amounts.
select company_id,dossier_id,source_type,source_id, count(*) as rows,
       sum(coalesce(debit,0)-coalesce(credit,0)) as residual_mad
from public.ecritures_comptables
where is_validated
group by company_id,dossier_id,source_type,source_id
having count(*)<2 or source_id is null or source_type is null
   or sum(coalesce(debit,0)-coalesce(credit,0))<>0
   or bool_or(coalesce(debit,0)<0 or coalesce(credit,0)<0 or (debit>0 and credit>0));

-- 2. Customer cash above confirmed total net of finalized credit notes as of Casablanca today.
with cash as (
  select invoice_id, sum(montant) paid from public.invoice_payments
  where allocation_status='confirmed' and payment_type='encaissement'
    and date_paiement <= (current_timestamp at time zone 'Africa/Casablanca')::date
  group by invoice_id
), notes as (
  select linked_invoice_id,user_id,dossier_id,client_id,sum(total) credited from public.invoices
  where invoice_type='avoir_client' and status::text in ('sent','paid','overdue','partiellement_payee')
    and issue_date <= (current_timestamp at time zone 'Africa/Casablanca')::date
  group by linked_invoice_id,user_id,dossier_id,client_id
)
select i.id,i.issue_date,c.paid,greatest(0,i.total-coalesce(n.credited,0)) as allowed_mad
from public.invoices i join cash c on c.invoice_id=i.id
left join notes n on n.linked_invoice_id=i.id and n.user_id=i.user_id
  and n.dossier_id is not distinct from i.dossier_id and n.client_id is not distinct from i.client_id
where c.paid>greatest(0,i.total-coalesce(n.credited,0));

-- 3. Issued invoice accounting amount disagrees with posting evidence.
-- Mutability and which version was first issued are UNVERIFIED for rows without audit history.
select i.id,i.issue_date,i.total,sum(coalesce(e.debit,0)) as posted_debit_mad
from public.invoices i left join public.ecritures_comptables e
  on e.source_type='invoice' and e.source_id=i.id and e.is_validated
where coalesce(i.invoice_type,'facture')='facture'
  and i.status::text in ('sent','paid','overdue','partiellement_payee')
group by i.id,i.issue_date,i.total
having count(e.id)=0 or sum(coalesce(e.debit,0))<>i.total;

-- 4. Duplicate source batches across alternative scope encodings or repeated scoped booking.
select company_id,dossier_id,source_type,source_id,count(*)
from public.accounting_booking_batches
group by grouping sets ((company_id,dossier_id,source_type,source_id),(source_type,source_id))
having count(*)>1;

-- 5. Writes to a locked period after its current lock timestamp.
-- A later lock/reopen cycle can obscure older writes. Compare IDs with the audit trail.
select p.id as period_id,'ledger' as source,e.id,e.date_ecriture
from public.accounting_periods p join public.ecritures_comptables e
  on (p.dossier_id=e.dossier_id or (p.dossier_id is null and e.dossier_id is null and p.company_id=e.company_id))
 and p.annee=extract(year from e.date_ecriture) and p.mois=extract(month from e.date_ecriture)
where p.is_locked and not coalesce(p.is_unlocked,false) and e.created_at>p.locked_at
union all
select p.id,'payment',e.id,e.date_paiement
from public.accounting_periods p join public.invoice_payments e
  on (p.dossier_id=e.dossier_id or (p.dossier_id is null and e.dossier_id is null and p.company_id=e.company_id))
 and p.annee=extract(year from e.date_paiement) and p.mois=extract(month from e.date_paiement)
where p.is_locked and not coalesce(p.is_unlocked,false) and e.created_at>p.locked_at;

-- 6. OCR purchase evidence that cannot be parsed without a manual review.
select id, created_at
from public.receipts
where status::text='matched' and ocr_data->>'document_type' in ('invoice','receipt')
and (coalesce(ocr_data->>'date','') !~ '^\d{4}-\d{2}-\d{2}$'
  or coalesce(ocr_data->>'amount_ht','') !~ '^-?\d+(\.\d+)?$'
  or coalesce(ocr_data->>'amount_ttc',ocr_data->>'amount','') !~ '^-?\d+(\.\d+)?$');

rollback;
