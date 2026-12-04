alter table public.workspace_projects
  add column billing_mode text not null default 'time_and_materials'
    check (billing_mode in ('time_and_materials', 'fixed_fee')),
  add column remaining_cost_estimate numeric(12,2) check (remaining_cost_estimate >= 0);

alter table public.workspace_project_entries
  add column approved_for_billing boolean not null default false,
  add column billing_approved_at timestamptz,
  add column billing_approved_by uuid references auth.users(id) on delete set null,
  add column assignee_id uuid references auth.users(id) on delete set null,
  add column estimated_hours numeric(7,2) check (estimated_hours >= 0),
  add column is_blocked boolean not null default false;

alter table public.workspace_project_entries drop constraint workspace_project_entries_kind_check;
alter table public.workspace_project_entries drop constraint workspace_project_entries_check1;
alter table public.workspace_project_entries
  add constraint workspace_project_entries_kind_check check (kind in ('task', 'time', 'expense', 'milestone')),
  add constraint workspace_project_entries_completion_check
    check (kind in ('task', 'milestone') or (entry_date is not null and not completed)),
  add constraint workspace_project_entries_planning_check
    check ((kind in ('task', 'milestone') or (assignee_id is null and estimated_hours is null and not is_blocked))
      and not (completed and is_blocked));

alter table public.invoices
  add column project_billing_project_id uuid references public.workspace_projects(id) on delete restrict;

create index invoices_project_billing_idx on public.invoices (project_billing_project_id)
  where project_billing_project_id is not null;

create table public.workspace_project_invoice_lines (
  invoice_id uuid not null references public.invoices(id) on delete cascade,
  entry_id uuid not null references public.workspace_project_entries(id) on delete restrict,
  amount numeric(12,2) not null check (amount > 0),
  primary key (invoice_id, entry_id)
);

create index workspace_project_invoice_lines_entry_idx on public.workspace_project_invoice_lines (entry_id);
alter table public.workspace_project_invoice_lines enable row level security;
revoke all on public.workspace_project_invoice_lines from public, anon, authenticated;
grant select, insert on public.workspace_project_invoice_lines to service_role;

create function public.guard_project_invoice_fields()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.project_billing_project_id is not null and current_user in ('anon', 'authenticated') then
      raise exception 'project_invoice_origin_required';
    end if;
    return new;
  end if;

  if new.project_billing_project_id is distinct from old.project_billing_project_id then
    raise exception 'project_invoice_origin_immutable';
  end if;

  if old.project_billing_project_id is not null and (
    row(new.user_id, new.dossier_id, new.invoice_type, new.currency, new.items, new.client_id,
      new.subtotal, new.tax_amount, new.tax_rate, new.total, new.vat_treatment,
      new.discount_type, new.discount_mode, new.discount_value, new.discount_amount)
    is distinct from
    row(old.user_id, old.dossier_id, old.invoice_type, old.currency, old.items, old.client_id,
      old.subtotal, old.tax_amount, old.tax_rate, old.total, old.vat_treatment,
      old.discount_type, old.discount_mode, old.discount_value, old.discount_amount)
    or (old.status::text = 'cancelled' and new.status::text <> 'cancelled')
  ) then
    raise exception 'project_invoice_lines_immutable';
  end if;

  return new;
end;
$$;

create trigger guard_project_invoice_fields before insert or update on public.invoices
for each row execute function public.guard_project_invoice_fields();

create function public.guard_project_invoice_link()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.kind = 'invoice' then
      perform 1 from public.workspace_projects where id = old.project_id for update;
      if exists (
        select 1 from public.invoices
        where id = old.target_id and project_billing_project_id = old.project_id
      ) then
        raise exception 'project_invoice_link_immutable';
      end if;
    end if;
    return old;
  end if;

  if new.kind = 'invoice' then
    perform 1 from public.workspace_projects where id = new.project_id for update;
  end if;
  return new;
end;
$$;

create trigger guard_project_invoice_link before insert or delete on public.workspace_project_links
for each row execute function public.guard_project_invoice_link();

create function public.clear_deleted_project_invoice()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.workspace_project_links
    where project_id = old.project_billing_project_id and kind = 'invoice' and target_id = old.id;
  return old;
end;
$$;

create trigger clear_deleted_project_invoice after delete on public.invoices
for each row when (old.project_billing_project_id is not null)
execute function public.clear_deleted_project_invoice();

create function public.guard_billed_project_entry()
returns trigger language plpgsql set search_path = ''
as $$
declare
  reserved numeric;
begin
  if new.billable_value < old.billable_value or (old.completed and not new.completed) then
    select coalesce(sum(l.amount), 0) into reserved
    from public.workspace_project_invoice_lines l join public.invoices i on i.id = l.invoice_id
    where l.entry_id = old.id and i.status::text <> 'cancelled';
    if new.billable_value < reserved or (reserved > 0 and old.completed and not new.completed) then
      raise exception 'project_entry_already_billed';
    end if;
  end if;
  if row(new.title, new.billable_value, new.hours, new.completed)
    is distinct from row(old.title, old.billable_value, old.hours, old.completed) then
    new.approved_for_billing := false;
    new.billing_approved_at := null;
    new.billing_approved_by := null;
  end if;
  return new;
end;
$$;

create trigger guard_billed_project_entry before update on public.workspace_project_entries
for each row execute function public.guard_billed_project_entry();

create function public.create_project_invoice_draft(
  p_company_id uuid, p_project_id uuid, p_customer_id uuid, p_request_id uuid,
  p_number text, p_today date, p_tax_rate numeric, p_vat_treatment text, p_lines jsonb
) returns uuid
language plpgsql set search_path = ''
as $$
declare
  project public.workspace_projects%rowtype;
  company public.companies%rowtype;
  customer public.clients%rowtype;
  candidate record;
  reserved numeric;
  subtotal numeric := 0;
  tax numeric;
  delay_days integer;
  items jsonb := '[]'::jsonb;
begin
  select * into project from public.workspace_projects
    where id = p_project_id and company_id = p_company_id for update;
  if not found then raise exception 'project_billing_project_unavailable'; end if;

  select * into company from public.companies where id = p_company_id;
  if not found or company.is_suspended or company.subscription_status::text = 'expired'
    or company.plan::text = 'free' then raise exception 'project_billing_project_unavailable'; end if;

  if exists (
    select 1 from public.invoices where id = p_request_id and user_id = company.user_id
    and project_billing_project_id = project.id and client_id = p_customer_id
  ) then return p_request_id; end if;

  select c.* into customer from public.clients c
    join public.workspace_project_links l on l.target_id = c.id and l.kind = 'client'
    where c.id = p_customer_id and c.user_id = company.user_id and c.dossier_id is null
      and l.project_id = project.id for share of c, l;
  if not found then raise exception 'project_billing_client_required'; end if;

  if exists (
    select 1 from public.workspace_project_links l join public.invoices i on i.id = l.target_id
    where l.project_id = project.id and l.kind = 'invoice' and i.user_id = company.user_id
      and i.dossier_id is null and i.project_billing_project_id is null and i.status::text in ('draft', 'sent', 'paid', 'overdue', 'partiellement_payee')
  ) then raise exception 'project_billing_manual_invoices'; end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array'
    or jsonb_array_length(p_lines) not between 1 and 100
    or p_tax_rate is null or p_tax_rate < 0 or p_tax_rate > 100 or p_tax_rate <> round(p_tax_rate, 2)
    or (p_tax_rate = 0 and coalesce(p_vat_treatment, '') not in
      ('out_of_scope', 'exempt_without_deduction', 'exempt_with_deduction', 'suspension'))
    or (p_tax_rate <> 0 and p_vat_treatment is not null)
  then raise exception 'project_billing_invalid_lines'; end if;

  if (select count(distinct entry_id) from jsonb_to_recordset(p_lines) as line(entry_id uuid, amount numeric))
    <> jsonb_array_length(p_lines) then raise exception 'project_billing_invalid_lines'; end if;

  for candidate in
    select line.entry_id, line.amount, e.kind, e.completed, e.title, e.approved_for_billing, e.billable_value
    from jsonb_to_recordset(p_lines) as line(entry_id uuid, amount numeric)
    join public.workspace_project_entries e on e.id = line.entry_id and e.project_id = project.id
    order by e.id for update of e
  loop
    if not candidate.approved_for_billing
      or (candidate.kind in ('milestone', 'task') and not candidate.completed)
      or (project.billing_mode = 'fixed_fee') <> (candidate.kind = 'milestone')
      or candidate.amount is null or candidate.amount <= 0 or candidate.amount >= 10000000000
      or candidate.amount <> round(candidate.amount, 2)
    then raise exception 'project_billing_invalid_lines'; end if;

    select coalesce(sum(l.amount), 0) into reserved
    from public.workspace_project_invoice_lines l join public.invoices i on i.id = l.invoice_id
    where l.entry_id = candidate.entry_id and i.status::text <> 'cancelled';
    if candidate.amount > candidate.billable_value - reserved then
      raise exception 'project_billing_amount_changed';
    end if;

    subtotal := subtotal + candidate.amount;
    items := items || jsonb_build_array(jsonb_build_object(
      'description', candidate.title, 'quantity', 1, 'unit_price', candidate.amount,
      'tva_rate', p_tax_rate, 'amount', candidate.amount, 'project_entry_id', candidate.entry_id
    ));
  end loop;

  if jsonb_array_length(items) <> jsonb_array_length(p_lines) then raise exception 'project_billing_invalid_lines'; end if;

  tax := round(subtotal * p_tax_rate / 100, 2);
  delay_days := case lower(coalesce(customer.invoice_payment_delay, company.invoice_payment_delay, '30 jours'))
    when 'immédiat' then 0 when 'immediat' then 0 when '15 jours' then 15
    when '45 jours' then 45 when '60 jours' then 60 else 30 end;

  insert into public.invoices (
    id, user_id, client_id, invoice_number, invoice_type, status, issue_date, due_date,
    subtotal, tax_rate, tax_amount, total, currency, items, payment_method, vat_treatment, project_billing_project_id
  ) values (
    p_request_id, company.user_id, customer.id, p_number, 'facture', 'draft', p_today, p_today + delay_days,
    subtotal, p_tax_rate, tax, subtotal + tax, 'MAD', items, company.invoice_payment_method, p_vat_treatment, project.id
  );

  insert into public.workspace_project_invoice_lines(invoice_id, entry_id, amount)
  select p_request_id, line.entry_id, line.amount
  from jsonb_to_recordset(p_lines) as line(entry_id uuid, amount numeric);

  insert into public.workspace_project_links (project_id, kind, target_id)
  values (project.id, 'invoice', p_request_id);

  return p_request_id;
end;
$$;

revoke all on function public.create_project_invoice_draft(uuid, uuid, uuid, uuid, text, date, numeric, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_project_invoice_draft(uuid, uuid, uuid, uuid, text, date, numeric, text, jsonb)
  to service_role;
revoke all on function public.guard_project_invoice_fields(), public.guard_project_invoice_link(),
  public.clear_deleted_project_invoice(), public.guard_billed_project_entry() from public, anon, authenticated;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 168, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
