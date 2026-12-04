alter table public.clients
  add column billing_email text,
  add column invoice_payment_delay text check (invoice_payment_delay in ('Immédiat', '15 jours', '30 jours', '45 jours', '60 jours'));

alter table public.invoices
  add column recurring_source_invoice_id uuid,
  add column recurring_billing_month date;

create unique index invoices_recurring_billing_period
  on public.invoices(recurring_source_invoice_id, recurring_billing_month)
  where recurring_source_invoice_id is not null;

create table public.recurring_invoice_schedules (
  source_invoice_id uuid primary key references public.invoices(id) on delete cascade,
  billing_day smallint not null check (billing_day between 1 and 31),
  next_run_on date not null,
  last_run_on date,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

create index recurring_invoice_schedules_due
  on public.recurring_invoice_schedules(next_run_on, source_invoice_id) where enabled;

alter table public.recurring_invoice_schedules enable row level security;
revoke all on public.recurring_invoice_schedules from public, anon, authenticated;
grant select, insert, update on public.recurring_invoice_schedules to service_role;

create function public.recurring_invoice_billing_date(p_month date, p_day integer)
returns date language sql immutable set search_path = '' as $$
  select p_month + least(p_day - 1, (p_month + interval '1 month')::date - p_month - 1)
$$;

create function public.set_recurring_invoice_schedule(p_source uuid, p_day integer, p_today date)
returns public.recurring_invoice_schedules
language plpgsql set search_path = '' as $$
declare
  month_start date := date_trunc('month', p_today)::date;
  current_run date := public.recurring_invoice_billing_date(month_start, p_day);
  following_run date := public.recurring_invoice_billing_date((month_start + interval '1 month')::date, p_day);
  result public.recurring_invoice_schedules;
begin
  insert into public.recurring_invoice_schedules as schedule (source_invoice_id, billing_day, next_run_on)
  values (p_source, p_day, case when current_run > p_today then current_run else following_run end)
  on conflict (source_invoice_id) do update set
    billing_day = excluded.billing_day,
    enabled = true,
    next_run_on = case
      when schedule.enabled and schedule.billing_day = excluded.billing_day then schedule.next_run_on
      when schedule.last_run_on >= month_start then following_run
      else excluded.next_run_on
    end,
    updated_at = now()
  returning * into result;
  return result;
end;
$$;

revoke all on function public.set_recurring_invoice_schedule(uuid, integer, date) from public, anon, authenticated;
grant execute on function public.set_recurring_invoice_schedule(uuid, integer, date) to service_role;

-- The row lock serializes draft creation with other workers and schedule edits.
-- Draft, notification and cursor advance commit together.
create function public.create_recurring_invoice_draft(
  p_source uuid, p_run_on date, p_today date, p_number text
) returns uuid
language plpgsql set search_path = ''
as $$
declare
  schedule public.recurring_invoice_schedules%rowtype;
  source public.invoices%rowtype;
  customer public.clients%rowtype;
  draft_id uuid;
  payment_delay text;
  following_month date;
begin
  select * into schedule from public.recurring_invoice_schedules
    where source_invoice_id = p_source for update;
  if not found or not schedule.enabled or schedule.next_run_on <> p_run_on or p_run_on > p_today then
    return null;
  end if;

  select * into source from public.invoices where id = p_source for share;
  if not found or source.invoice_type is distinct from 'facture'
    or source.status not in ('sent', 'paid', 'overdue', 'partiellement_payee')
    or source.currency <> 'MAD' or source.recurring_source_invoice_id is not null then
    raise exception 'invalid_recurring_invoice_source';
  end if;

  select * into customer from public.clients where id = source.client_id and user_id = source.user_id
    and dossier_id is not distinct from source.dossier_id;
  if not found then raise exception 'invalid_recurring_invoice_client'; end if;

  if source.dossier_id is null then
    select invoice_payment_delay into payment_delay from public.companies where user_id = source.user_id;
  else
    select invoice_payment_delay into payment_delay from public.dossiers
      where id = source.dossier_id and fiduciaire_user_id = source.user_id;
  end if;
  if not found then raise exception 'invalid_recurring_invoice_scope'; end if;

  payment_delay := lower(coalesce(customer.invoice_payment_delay, payment_delay, '30 jours'));
  insert into public.invoices (
    user_id, dossier_id, client_id, invoice_number, invoice_type, status, issue_date, due_date,
    subtotal, tax_rate, tax_amount, total, currency, items, notes, payment_method, vat_treatment,
    discount_type, discount_mode, discount_value, discount_amount,
    recurring_source_invoice_id, recurring_billing_month
  ) values (
    source.user_id, source.dossier_id, source.client_id, p_number, 'facture', 'draft', p_today,
    p_today + case payment_delay when 'immédiat' then 0 when 'immediat' then 0
      when '15 jours' then 15 when '45 jours' then 45 when '60 jours' then 60 else 30 end,
    source.subtotal, source.tax_rate, source.tax_amount, source.total, source.currency,
    source.items, source.notes, source.payment_method, source.vat_treatment,
    source.discount_type, source.discount_mode, source.discount_value, source.discount_amount,
    p_source, date_trunc('month', p_run_on)::date
  ) returning id into draft_id;

  following_month := (date_trunc('month', p_run_on) + interval '1 month')::date;
  update public.recurring_invoice_schedules set last_run_on = p_run_on, updated_at = now(),
    next_run_on = public.recurring_invoice_billing_date(following_month, schedule.billing_day)
    where source_invoice_id = p_source;

  insert into public.notifications (user_id, type, title, message, link)
  values (
    source.user_id, 'recurring_invoice_draft', 'Brouillon de facture récurrente',
    'La facture ' || p_number || ' pour ' || customer.name || ' est prête à vérifier.',
    case when source.dossier_id is null then '/factures/'
      else '/comptable-pro/dossiers/' || source.dossier_id || '/factures/' end || draft_id
  );
  return draft_id;
end;
$$;

revoke all on function public.create_recurring_invoice_draft(uuid, date, date, text) from public, anon, authenticated;
grant execute on function public.create_recurring_invoice_draft(uuid, date, date, text) to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 142, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
