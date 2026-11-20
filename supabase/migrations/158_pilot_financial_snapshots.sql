alter table public.companies add column pilot_go_live_date date;

create table public.company_tax_policies (
  company_id uuid primary key references public.companies(id),
  tax_point text check (tax_point in ('cash','debit')),
  rounding_policy text not null default 'rate_bucket' check (rounding_policy in ('rate_bucket','line')),
  accountant_confirmed_at timestamptz,
  check (accountant_confirmed_at is null or tax_point is not null)
);
create table public.company_vat_rates (
  company_id uuid not null references public.company_tax_policies(company_id),
  rate_code text not null,
  valid_from date not null,
  rate numeric(5,2) not null check (rate between 0 and 100),
  primary key (company_id, rate_code, valid_from)
);
alter table public.company_tax_policies enable row level security;
alter table public.company_vat_rates enable row level security;
create policy "Owners manage company tax policy" on public.company_tax_policies for all to authenticated
using (exists(select 1 from public.companies c where c.id = company_id and c.user_id = auth.uid()))
with check (exists(select 1 from public.companies c where c.id = company_id and c.user_id = auth.uid()));
create policy "Owners manage company rates" on public.company_vat_rates for all to authenticated
using (exists(select 1 from public.companies c where c.id = company_id and c.user_id = auth.uid()))
with check (exists(select 1 from public.companies c where c.id = company_id and c.user_id = auth.uid()));

create function public.pilot_financial_snapshot(p_company uuid, p_dossier uuid, p_from date, p_until date, p_journal text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  with scope as (
    select c.id, c.user_id, c.pilot_go_live_date,
      greatest(p_from, c.pilot_go_live_date) as start_day,
      least(p_until, (statement_timestamp() at time zone 'Africa/Casablanca')::date + 1) as end_day
    from public.companies c
    where c.id = p_company and p_from < p_until and auth.uid() is not null
      and (c.user_id = auth.uid() or public.member_has_permission('accounting','read',c.user_id,p_dossier))
      and (p_dossier is null or exists (
        select 1 from public.dossiers d where d.id = p_dossier and d.fiduciaire_user_id = c.user_id
      ))
  ), document_day as (
    select i.issue_date as metric_day,
      sum((i.subtotal - coalesce(i.discount_amount,0)) *
        case when i.invoice_type = 'avoir_client' then -1 else 1 end)
        filter (where upper(coalesce(i.currency,'MAD')) = 'MAD') billed_ht,
      count(*) filter (where upper(coalesce(i.currency,'MAD')) = 'MAD') document_count,
      count(*) filter (where upper(coalesce(i.currency,'MAD')) <> 'MAD') foreign_count
    from scope s join public.invoices i on i.user_id = s.user_id and i.dossier_id is not distinct from p_dossier
    where i.invoice_type in ('facture','avoir_client')
      and i.status::text in ('sent','paid','overdue','partiellement_payee')
      and (s.user_id = auth.uid() or public.member_has_permission('invoice','read',s.user_id,p_dossier))
      and i.issue_date >= s.start_day and i.issue_date < s.end_day
    group by i.issue_date
  ), ledger as (
    select e.id,e.date_ecriture,e.numero_piece,e.journal,e.compte,e.compte_label,e.libelle,e.debit,e.credit,e.source_type,e.source_id
    from scope s join public.ecritures_comptables e
      on e.dossier_id is not distinct from p_dossier and (p_dossier is not null or e.company_id = s.id)
    where e.date_ecriture >= s.start_day and e.date_ecriture < s.end_day
      and e.is_validated is true
      and (p_journal is null or p_journal = '__summary__' or e.journal = p_journal)
  ), ledger_day as (
    select date_ecriture as metric_day,
      sum(coalesce(credit,0) - coalesce(debit,0)) filter (where left(compte,3) in ('711','712')) revenue,
      count(*) as ledger_count
    from ledger group by date_ecriture
  )
  select jsonb_build_object(
    'asOf', statement_timestamp(), 'goLiveDate', s.pilot_go_live_date,
    'days', coalesce((select jsonb_agg(jsonb_build_object(
      'date', coalesce(d.metric_day,l.metric_day), 'billed', coalesce(d.billed_ht,0), 'revenue', coalesce(l.revenue,0),
      'documents', coalesce(d.document_count,0), 'foreignDocuments', coalesce(d.foreign_count,0),
      'entries', coalesce(l.ledger_count,0)
    ) order by coalesce(d.metric_day,l.metric_day)) from document_day d full join ledger_day l using(metric_day)), '[]'::jsonb),
    'rowCount', (select count(*) from ledger),
    'rows', case when p_journal = '__summary__' then null
      when (select count(*) from ledger) > 10000 then null
      else coalesce((select jsonb_agg(to_jsonb(ledger) order by date_ecriture,id) from ledger), '[]'::jsonb) end
  ) from scope s;
$$;

revoke all on function public.pilot_financial_snapshot(uuid,uuid,date,date,text) from public, anon;
grant execute on function public.pilot_financial_snapshot(uuid,uuid,date,date,text) to authenticated;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 158, now()) on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
