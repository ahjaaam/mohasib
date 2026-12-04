create table if not exists public.workspace_hr_employees (
  id uuid primary key,
  company_id uuid not null references public.companies(id),
  first_name text not null check (length(btrim(first_name)) between 1 and 100),
  last_name text not null check (length(btrim(last_name)) between 1 and 100),
  position text not null check (length(btrim(position)) between 1 and 120),
  department text not null check (length(department) <= 120),
  hired_on date not null,
  ended_on date check (ended_on >= hired_on),
  revision integer not null default 1,
  unique (company_id, id)
);

create table if not exists public.workspace_hr_absences (
  id uuid primary key,
  company_id uuid not null,
  employee_id uuid not null,
  kind text not null check (kind in ('leave', 'unpaid', 'other')),
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on),
  cancelled_at timestamptz,
  foreign key (company_id, employee_id) references public.workspace_hr_employees(company_id, id)
);

create index if not exists workspace_hr_absences_period
on public.workspace_hr_absences(company_id, starts_on, ends_on) where cancelled_at is null;

alter table public.workspace_hr_employees enable row level security;
alter table public.workspace_hr_absences enable row level security;
revoke all on public.workspace_hr_employees, public.workspace_hr_absences from public, anon, authenticated;

create or replace function public.assert_workspace_hr_owner(p_company uuid, p_actor uuid, p_write boolean)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (
    select 1 from public.companies
    where id = p_company and user_id = p_actor and not coalesce(is_suspended, false)
      and (not p_write or subscription_status is distinct from 'expired')
  ) then raise exception 'hr_forbidden'; end if;
end;
$$;

create or replace function public.read_workspace_hr(p_company uuid, p_actor uuid, p_from date, p_to date)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  perform public.assert_workspace_hr_owner(p_company, p_actor, false);
  if p_from is null or p_to is null or p_to - p_from not between 0 and 31 then
    raise exception 'hr_period_invalid';
  end if;
  insert into public.audit_logs(user_id, company_id, action, entity_type)
  values (p_actor, p_company, 'READ', 'workspace_hr');
  return jsonb_build_object(
    'employees', coalesce((
      select jsonb_agg(to_jsonb(e) - 'company_id' order by e.last_name, e.first_name, e.id)
      from public.workspace_hr_employees e where e.company_id = p_company
    ), '[]'::jsonb),
    'absences', coalesce((
      select jsonb_agg(to_jsonb(a) - 'company_id' - 'cancelled_at' order by a.starts_on, a.id)
      from public.workspace_hr_absences a
      where a.company_id = p_company and a.cancelled_at is null
        and a.starts_on <= p_to and a.ends_on >= p_from
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.save_workspace_hr_employee(
  p_company uuid, p_actor uuid, p_id uuid, p_revision integer,
  p_first_name text, p_last_name text, p_position text, p_department text,
  p_hired_on date, p_ended_on date
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  entry public.workspace_hr_employees%rowtype;
begin
  perform public.assert_workspace_hr_owner(p_company, p_actor, true);
  if p_revision is null then
    insert into public.workspace_hr_employees(id, company_id, first_name, last_name, position, department, hired_on, ended_on)
    values (p_id, p_company, p_first_name, p_last_name, p_position, p_department, p_hired_on, p_ended_on)
    on conflict (id) do nothing;
    if not found then
      if exists (
        select 1 from public.workspace_hr_employees
        where company_id = p_company and id = p_id and revision = 1
          and (first_name, last_name, position, department, hired_on, ended_on) is not distinct from
              (p_first_name, p_last_name, p_position, p_department, p_hired_on, p_ended_on)
      ) then return; end if;
      raise exception 'hr_employee_conflict';
    end if;
  else
    select * into entry from public.workspace_hr_employees
    where company_id = p_company and id = p_id for update;
    if not found or entry.revision <> p_revision then raise exception 'hr_employee_conflict'; end if;
    if exists (
      select 1 from public.workspace_hr_absences
      where company_id = p_company and employee_id = p_id and cancelled_at is null
        and (starts_on < p_hired_on or ends_on > p_ended_on)
    ) then raise exception 'hr_employee_absences_outside_employment'; end if;
    update public.workspace_hr_employees set first_name = p_first_name, last_name = p_last_name,
      position = p_position, department = p_department, hired_on = p_hired_on,
      ended_on = p_ended_on, revision = revision + 1
    where company_id = p_company and id = p_id;
  end if;
  insert into public.audit_logs(user_id, company_id, action, entity_type, entity_id)
  values (p_actor, p_company, case when p_revision is null then 'CREATE' else 'UPDATE' end, 'workspace_hr_employee', p_id);
end;
$$;

create or replace function public.record_workspace_hr_absence(
  p_company uuid, p_actor uuid, p_id uuid, p_employee uuid, p_kind text, p_from date, p_to date
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  employee public.workspace_hr_employees%rowtype;
begin
  perform public.assert_workspace_hr_owner(p_company, p_actor, true);
  select * into employee from public.workspace_hr_employees
  where id = p_employee and company_id = p_company for update;
  if not found then raise exception 'hr_employee_missing'; end if;
  if exists (
    select 1 from public.workspace_hr_absences
    where company_id = p_company and id = p_id and cancelled_at is null
      and (employee_id, kind, starts_on, ends_on) = (p_employee, p_kind, p_from, p_to)
  ) then return; end if;
  if p_from < employee.hired_on or p_to > employee.ended_on then raise exception 'hr_absence_outside_employment'; end if;
  if exists (
    select 1 from public.workspace_hr_absences
    where company_id = p_company and employee_id = p_employee and cancelled_at is null
      and starts_on <= p_to and ends_on >= p_from
  ) then raise exception 'hr_absence_overlap'; end if;
  insert into public.workspace_hr_absences(id, company_id, employee_id, kind, starts_on, ends_on)
  values (p_id, p_company, p_employee, p_kind, p_from, p_to);
  insert into public.audit_logs(user_id, company_id, action, entity_type, entity_id)
  values (p_actor, p_company, 'CREATE', 'workspace_hr_absence', p_id);
end;
$$;

create or replace function public.cancel_workspace_hr_absence(p_company uuid, p_actor uuid, p_id uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform public.assert_workspace_hr_owner(p_company, p_actor, true);
  update public.workspace_hr_absences set cancelled_at = now()
  where id = p_id and company_id = p_company and cancelled_at is null;
  if found then
    insert into public.audit_logs(user_id, company_id, action, entity_type, entity_id)
    values (p_actor, p_company, 'CANCEL', 'workspace_hr_absence', p_id);
  elsif not exists (
    select 1 from public.workspace_hr_absences where company_id = p_company and id = p_id
  ) then raise exception 'hr_absence_missing'; end if;
end;
$$;

revoke all on function public.assert_workspace_hr_owner(uuid, uuid, boolean),
  public.read_workspace_hr(uuid, uuid, date, date),
  public.save_workspace_hr_employee(uuid, uuid, uuid, integer, text, text, text, text, date, date),
  public.record_workspace_hr_absence(uuid, uuid, uuid, uuid, text, date, date),
  public.cancel_workspace_hr_absence(uuid, uuid, uuid)
from public, anon, authenticated;

grant select, insert, update on public.workspace_hr_employees, public.workspace_hr_absences to service_role;
grant execute on function public.assert_workspace_hr_owner(uuid, uuid, boolean),
  public.read_workspace_hr(uuid, uuid, date, date),
  public.save_workspace_hr_employee(uuid, uuid, uuid, integer, text, text, text, text, date, date),
  public.record_workspace_hr_absence(uuid, uuid, uuid, uuid, text, date, date),
  public.cancel_workspace_hr_absence(uuid, uuid, uuid)
to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 170, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at
where public.app_schema_version.version <= excluded.version;

notify pgrst, 'reload schema';
