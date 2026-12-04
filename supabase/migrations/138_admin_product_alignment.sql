-- No automatic repricing of existing accounts or subscription history.
alter table public.subscriptions add column if not exists payment_confirmed_at timestamptz;
-- Earlier migrations only tracked status on fiduciaire_waitlist, not demo_requests.
-- Existing demos and future submissions start in the new admin queue.
alter table public.demo_requests add column if not exists status text not null default 'nouveau';
alter table public.demo_requests add column if not exists admin_notes text;
alter table public.demo_requests add column if not exists company_id uuid references public.companies(id) on delete set null;
-- Migration 041's CREATE TABLE IF NOT EXISTS leaves older custom request tables unchanged.
alter table public.custom_requests add column if not exists status text not null default 'nouveau';
create index if not exists idx_demo_requests_admin_queue on public.demo_requests(status, created_at desc);
insert into public.plan_limits (plan, label, price_monthly, ocr_limit, storage_gb, dossiers_limit, users_limit, employee_limit, has_bank_import, has_paie, has_export_fiduciaire, has_avoirs, has_tva_edi)
values ('essentiel', 'Essentiel', 290, 100, -1, 0, 1, 0, false, false, false, true, false)
on conflict (plan) do nothing;

-- The quote snapshot prevents applying a price changed by another admin tab.
-- Entitlements, access state and subscription history commit together.
create or replace function public.admin_transition_account(
  p_company_id uuid, p_status text, p_end_date date, p_billing_period text,
  p_quote jsonb, p_plan text, p_monthly numeric, p_amount numeric, p_limits jsonb,
  p_payment_method text, p_payment_reference text, p_payment_confirmed boolean, p_admin_email text
) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_company public.companies%rowtype;
  v_subscription uuid;
begin
  if p_status not in ('free','trial','active','grace','expired') then raise exception 'invalid status'; end if;
  if p_billing_period not in ('monthly','annual') then raise exception 'invalid billing period'; end if;
  if p_status = 'active' and (p_end_date is null or p_end_date < current_date or p_quote is null or p_monthly is null or p_amount is null or p_monthly < 0 or p_amount < 0) then
    raise exception 'active access requires a saved quote and valid dates';
  end if;
  if p_status = 'active' and p_plan not in ('essentiel','business','custom','entreprise','cabinet') then raise exception 'invalid paid package'; end if;
  if p_status = 'trial' and (p_end_date is null or p_end_date < current_date) then raise exception 'trial requires a valid end date'; end if;
  if p_payment_confirmed and (p_status <> 'active' or p_amount <= 0 or coalesce(p_payment_method,'') in ('','gratuit') or coalesce(trim(p_payment_reference),'') = '') then
    raise exception 'payment confirmation requires amount, method and reference';
  end if;
  select * into v_company from public.companies where id = p_company_id for update;
  if not found then raise exception 'company not found'; end if;
  if v_company.pricing_configuration is distinct from p_quote then raise exception 'quote changed; reload the account'; end if;
  update public.companies set
    plan = case when p_status in ('free','trial') then p_status when p_status = 'active' then p_plan else plan end,
    subscription_status = p_status,
    subscription_ends_at = case when p_status in ('free','trial') then null else p_end_date end,
    trial_ends_at = case when p_status = 'trial' then p_end_date::timestamp + interval '1 day' - interval '1 millisecond' when p_status = 'free' then null else trial_ends_at end,
    scheduled_plan = null, scheduled_plan_date = null
  where id = p_company_id;
  if p_status in ('active','free','trial') then
    if p_limits is null or (p_limits->>'users')::integer < 1 then raise exception 'invalid limits'; end if;
    insert into public.company_limit_overrides (company_id, ocr_limit, storage_gb, dossiers_limit, users_limit, employee_limit,
      has_bank_import, has_export_fiduciaire, has_avoirs, has_paie, has_tva_edi, expires_at, reason, created_by_email, updated_at)
    values (p_company_id, (p_limits->>'ocr')::integer, (p_limits->>'storage')::integer, (p_limits->>'dossiers')::integer, (p_limits->>'users')::integer, 0,
      (p_limits->>'bank')::boolean, (p_limits->>'exports')::boolean, (p_limits->>'avoirs')::boolean, false, false, null,
      'Application de l’offre approuvée', p_admin_email, now())
    on conflict (company_id) do update set ocr_limit = excluded.ocr_limit, storage_gb = excluded.storage_gb,
      dossiers_limit = excluded.dossiers_limit, users_limit = excluded.users_limit, employee_limit = 0,
      has_bank_import = excluded.has_bank_import, has_export_fiduciaire = excluded.has_export_fiduciaire, has_avoirs = excluded.has_avoirs,
      has_paie = false, has_tva_edi = false, expires_at = null, reason = excluded.reason, created_by_email = excluded.created_by_email, updated_at = now();
  end if;
  if p_status <> 'grace' then
    update public.subscriptions set status = case when p_status = 'expired' then 'expired' else 'cancelled' end
    where company_id = p_company_id and status = 'active';
  end if;
  if p_status = 'active' then
    insert into public.subscriptions (company_id, plan, previous_plan, change_type, billing_period, amount_mad, payment_method, payment_reference,
      payment_confirmed_at, starts_at, ends_at, status, created_by_email, pricing_configuration)
    values (p_company_id, p_plan, v_company.plan, case when v_company.subscription_status = 'active' then 'renewal' else 'activation' end,
      p_billing_period, p_amount, nullif(p_payment_method,''), nullif(p_payment_reference,''),
      case when p_payment_confirmed then now() else null end, current_date, p_end_date, 'active', p_admin_email, p_quote)
    returning id into v_subscription;
  end if;
  return v_subscription;
end;
$$;
revoke all on function public.admin_transition_account(uuid,text,date,text,jsonb,text,numeric,numeric,jsonb,text,text,boolean,text) from public;
grant execute on function public.admin_transition_account(uuid,text,date,text,jsonb,text,numeric,numeric,jsonb,text,text,boolean,text) to service_role;
notify pgrst, 'reload schema';

create or replace function public.admin_product_report(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
with owners as (
  -- Unscoped legacy rows cannot be assigned to one of several companies.
  select user_id, (array_agg(id))[1] company_id from public.companies group by user_id having count(*) = 1
), raw_events as (
  select 'invoices' kind, i.created_at at_time, o.company_id from public.invoices i
    left join public.dossiers d on d.id = i.dossier_id left join owners o on o.user_id = coalesce(d.fiduciaire_user_id, i.user_id)
  union all select 'receipts', r.created_at, o.company_id from public.receipts r
    left join public.dossiers d on d.id = r.dossier_id left join owners o on o.user_id = coalesce(d.fiduciaire_user_id, r.user_id)
  union all select 'documents', r.created_at, o.company_id from public.company_documents r
    left join public.dossiers d on d.id = r.dossier_id left join owners o on o.user_id = coalesce(d.fiduciaire_user_id, r.user_id)
  union all select 'bank', r.created_at, coalesce(r.company_id, o.company_id) from public.bank_statements r left join owners o on o.user_id = r.user_id
  union all select 'transactions', r.created_at, o.company_id from public.transactions r
    left join public.dossiers d on d.id = r.dossier_id left join owners o on o.user_id = coalesce(d.fiduciaire_user_id, r.user_id)
  union all select 'payments', r.created_at, coalesce(r.company_id, o.company_id) from public.invoice_payments r
    left join public.dossiers d on d.id = r.dossier_id left join owners o on o.user_id = d.fiduciaire_user_id
  union all select 'assistant', min(r.started_at), r.company_id from public.ai_chat_calls r group by r.company_id, r.request_id
), events as (
  select * from raw_events where (p_from is null or at_time >= p_from) and (p_to is null or at_time <= p_to)
), cohort as (
  select * from public.companies where (p_from is null or created_at >= p_from) and (p_to is null or created_at <= p_to)
), contracts as (
  select distinct on (s.company_id) s.* from public.subscriptions s join public.companies c on c.id = s.company_id
  where s.status = 'active' and s.starts_at <= current_date and s.ends_at >= current_date and s.amount_mad > 0
    and coalesce(s.payment_method,'') <> 'gratuit' and c.subscription_status = 'active' and not coalesce(c.is_suspended,false)
    and coalesce(c.lifecycle_stage,'') <> 'archived'
  order by s.company_id, s.created_at desc, s.id
), usage as (select kind, count(*) amount from events group by kind), plans as (
  select coalesce(plan,'unknown') plan, count(*) amount from public.companies group by plan
)
select jsonb_build_object(
  'accounts', (select count(*) from public.companies),
  'new_accounts', (select count(*) from cohort),
  'activated_new_accounts', (select count(*) from cohort c where exists (select 1 from events e where e.company_id = c.id)),
  'active_accounts', (select count(distinct company_id) from events),
  'unattributed_events', (select count(*) from events where company_id is null),
  'free', (select count(*) from public.companies where subscription_status = 'free'),
  'trials', (select count(*) from public.companies where subscription_status = 'trial' and trial_ends_at >= now()),
  'suspended', (select count(*) from public.companies where is_suspended),
  'expiring', (select count(*) from public.companies where subscription_status = 'active' and subscription_ends_at between current_date and current_date + 7),
  'paid_contracts', (select count(*) from contracts),
  'mrr', (select coalesce(sum(amount_mad / case when billing_period = 'annual' then 12 else 1 end),0) from contracts),
  'confirmed_payments', (select coalesce(sum(amount_mad),0) from public.subscriptions where payment_confirmed_at is not null and (p_from is null or payment_confirmed_at >= p_from) and (p_to is null or payment_confirmed_at <= p_to)),
  'open_demos', (select count(*) from public.demo_requests where status in ('nouveau','contacté')),
  'pending_signups', (select count(*) from public.fiduciaire_waitlist where request_kind = 'signup' and status = 'pending'),
  'open_support', (select count(*) from public.support_tickets where status in ('nouveau','contacté')),
  'open_requests', (select count(*) from public.upgrade_requests where status in ('nouveau','contacté')) + (select count(*) from public.custom_requests where status in ('nouveau','contacté')),
  'usage', coalesce((select jsonb_object_agg(kind, amount) from usage),'{}'::jsonb),
  'plans', coalesce((select jsonb_object_agg(plan, amount) from plans),'{}'::jsonb)
);
$$;
revoke all on function public.admin_product_report(timestamptz,timestamptz) from public;
grant execute on function public.admin_product_report(timestamptz,timestamptz) to service_role;
notify pgrst, 'reload schema';

create or replace function public.admin_user_directory(p_search text default '', p_status text default '', p_role text default '', p_inactive_days integer default null, p_offset integer default 0)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
with directory as (
  select u.id, u.email, coalesce(u.raw_user_meta_data->>'full_name','') full_name,
    coalesce(nullif(u.phone,''),u.raw_user_meta_data->>'phone','') phone, u.created_at, u.last_sign_in_at,
    case when u.banned_until > now() then 'suspended' when u.email_confirmed_at is null then 'unverified' when u.last_sign_in_at is null then 'invited' else 'active' end status,
    coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.raison_sociale,'role','Propriétaire')) from public.companies c where c.user_id = u.id),'[]'::jsonb) ||
    coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.raison_sociale,'role',m.role_name,'status',m.status)) from public.user_memberships m join public.companies c on c.id = m.company_id
      where m.user_id = u.id and m.status <> 'revoked' and c.user_id <> u.id),'[]'::jsonb) accounts,
    (select count(*) from public.support_tickets t where t.user_id = u.id and t.status in ('nouveau','contacté')) tickets
  from auth.users u
), filtered as (
  select * from directory d where
    (p_search = '' or concat_ws(' ',email,full_name,phone,accounts::text) ilike '%' || p_search || '%')
    and (p_status = '' or status = p_status)
    and (p_role = '' or exists (select 1 from jsonb_array_elements(accounts) a where a->>'role' = p_role))
    and (p_inactive_days is null or coalesce(last_sign_in_at,created_at) < now() - make_interval(days => greatest(1, p_inactive_days)))
), page as (select * from filtered order by created_at desc, id limit 50 offset greatest(0, least(p_offset,5000000)))
select jsonb_build_object('total',(select count(*) from filtered),'users',coalesce((select jsonb_agg(page order by created_at desc,id) from page),'[]'::jsonb));
$$;
revoke all on function public.admin_user_directory(text,text,text,integer,integer) from public;
grant execute on function public.admin_user_directory(text,text,text,integer,integer) to service_role;
notify pgrst, 'reload schema';
create or replace function public.admin_account_activity(p_company uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
with account as (select c.*, (select count(*) from public.companies c2 where c2.user_id=c.user_id)=1 attributable from public.companies c where c.id=p_company), events as (
  select i.created_at at_time, 'Facture' kind, i.invoice_number label from public.invoices i join account c on c.user_id=i.user_id and c.attributable
  union all select r.created_at, 'Justificatif', r.file_name from public.receipts r join account c on c.user_id=r.user_id and c.attributable
  union all select d.created_at, 'Document', d.name from public.company_documents d join account c on c.user_id=d.user_id and c.attributable
  union all select t.created_at, 'Transaction', 'Transaction créée' from public.transactions t join account c on c.user_id=t.user_id and c.attributable
  union all select b.created_at, 'Relevé', 'Relevé importé' from public.bank_statements b join account c on b.company_id=c.id or (b.company_id is null and b.user_id=c.user_id and c.attributable)
  union all select p.created_at, 'Règlement', 'Règlement enregistré' from public.invoice_payments p where p.company_id=p_company
  union all select min(a.started_at), 'Assistant', 'Demande à l’assistant' from public.ai_chat_calls a where a.company_id=p_company group by a.request_id
), recent as (select * from events order by at_time desc limit 30)
select jsonb_build_object('attributable', (select attributable from account),
  'last_activity', (select max(at_time) from events), 'activity_30', (select count(*) from events where at_time >= now()-interval '30 days'),
  'first_invoice', (select min(at_time) from events where kind='Facture'), 'first_document', (select min(at_time) from events where kind in ('Document','Justificatif')),
  'recent', coalesce((select jsonb_agg(recent order by at_time desc) from recent),'[]'::jsonb));
$$;
revoke all on function public.admin_account_activity(uuid) from public;
grant execute on function public.admin_account_activity(uuid) to service_role;
notify pgrst, 'reload schema';

insert into public.app_schema_version(singleton,version,applied_at) values (true,138,now())
on conflict(singleton) do update set version=excluded.version, applied_at=excluded.applied_at;
