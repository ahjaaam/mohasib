create table if not exists public.workspace_employment_versions (
  id uuid primary key,
  company_id uuid not null,
  employee_id uuid not null,
  effective_on date not null,
  revision integer not null check (revision > 0),
  contract_kind text not null check (contract_kind in ('cdi', 'cdd', 'seasonal', 'internship')),
  part_time boolean not null,
  position text not null check (length(btrim(position)) between 1 and 120),
  department text not null check (length(department) <= 120),
  cost_center text not null check (length(cost_center) <= 120),
  gross_monthly_centimes bigint not null check (gross_monthly_centimes between 0 and 999999999999),
  contract_end_on date check (contract_end_on >= effective_on),
  trial_end_on date check (trial_end_on >= effective_on),
  reason text not null check (length(btrim(reason)) between 1 and 400),
  recorded_at timestamptz not null default now(),
  recorded_by uuid not null references auth.users(id),
  unique (company_id, employee_id, effective_on, revision),
  foreign key (company_id, employee_id) references public.workspace_hr_employees(company_id, id)
);

create table if not exists public.workspace_hr_social_identity (
  company_id uuid not null,
  employee_id uuid not null,
  cnss_number text not null check (length(btrim(cnss_number)) between 1 and 40),
  primary key (company_id, employee_id),
  foreign key (company_id, employee_id) references public.workspace_hr_employees(company_id, id)
);

alter table public.workspace_employment_versions enable row level security;
alter table public.workspace_hr_social_identity enable row level security;
revoke all on public.workspace_employment_versions, public.workspace_hr_social_identity from public, anon, authenticated;
grant select, insert on public.workspace_employment_versions to service_role;
grant select, insert, update, delete on public.workspace_hr_social_identity to service_role;

create or replace function public.read_workspace_employee_file(p_company uuid, p_actor uuid, p_employee uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  employee public.workspace_hr_employees%rowtype;
begin
  perform public.assert_workspace_hr_owner(p_company, p_actor, false);
  select * into employee from public.workspace_hr_employees where company_id = p_company and id = p_employee;
  if not found then return null; end if;
  insert into public.audit_logs(user_id, company_id, action, entity_type, entity_id)
  values (p_actor, p_company, 'READ', 'workspace_employment_file', p_employee);
  return jsonb_build_object(
    'employee', to_jsonb(employee) - 'company_id',
    'cnssNumber', (select cnss_number from public.workspace_hr_social_identity where company_id = p_company and employee_id = p_employee),
    'versions', coalesce((
      select jsonb_agg(to_jsonb(v) - 'company_id' - 'employee_id' order by v.effective_on desc, v.revision desc)
      from public.workspace_employment_versions v where v.company_id = p_company and v.employee_id = p_employee
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.save_workspace_employment_version(
  p_company uuid, p_actor uuid, p_employee uuid, p_id uuid, p_previous_id uuid, p_values jsonb
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  employee public.workspace_hr_employees%rowtype;
  entry public.workspace_employment_versions%rowtype;
  prior public.workspace_employment_versions%rowtype;
begin
  perform public.assert_workspace_hr_owner(p_company, p_actor, true);
  select * into employee from public.workspace_hr_employees
  where company_id = p_company and id = p_employee for update;
  if not found then raise exception 'hr_employee_missing'; end if;

  entry := jsonb_populate_record(null::public.workspace_employment_versions, p_values);
  if entry.effective_on is null or entry.effective_on < employee.hired_on or entry.effective_on > employee.ended_on then
    raise exception 'hr_employment_date_invalid';
  end if;

  select * into prior from public.workspace_employment_versions
  where company_id = p_company and employee_id = p_employee and effective_on = entry.effective_on
  order by revision desc limit 1;
  if prior.id = p_id and
    (prior.contract_kind, prior.part_time, prior.position, prior.department, prior.cost_center, prior.gross_monthly_centimes,
      prior.contract_end_on, prior.trial_end_on, prior.reason) is not distinct from
    (entry.contract_kind, entry.part_time, entry.position, entry.department, entry.cost_center, entry.gross_monthly_centimes,
      entry.contract_end_on, entry.trial_end_on, entry.reason)
  then return; end if;
  if prior.id is distinct from p_previous_id then raise exception 'hr_employment_version_conflict'; end if;

  insert into public.workspace_employment_versions(id, company_id, employee_id, effective_on, revision, contract_kind,
    part_time, position, department, cost_center, gross_monthly_centimes, contract_end_on, trial_end_on, reason, recorded_by)
  values (p_id, p_company, p_employee, entry.effective_on, coalesce(prior.revision, 0) + 1, entry.contract_kind,
    entry.part_time, entry.position, entry.department, entry.cost_center, entry.gross_monthly_centimes,
    entry.contract_end_on, entry.trial_end_on, entry.reason, p_actor);

  insert into public.audit_logs(user_id, company_id, action, entity_type, entity_id)
  values (p_actor, p_company, case when p_previous_id is null then 'CREATE' else 'UPDATE' end, 'workspace_employment_version', p_id);
end;
$$;

create or replace function public.save_workspace_cnss_number(
  p_company uuid, p_actor uuid, p_employee uuid, p_number text
) returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform public.assert_workspace_hr_owner(p_company, p_actor, true);
  perform 1 from public.workspace_hr_employees where company_id = p_company and id = p_employee for update;
  if not found then raise exception 'hr_employee_missing'; end if;
  if p_number is null then
    delete from public.workspace_hr_social_identity where company_id = p_company and employee_id = p_employee;
  else
    insert into public.workspace_hr_social_identity(company_id, employee_id, cnss_number) values (p_company, p_employee, p_number)
    on conflict (company_id, employee_id) do update set cnss_number = excluded.cnss_number
    where workspace_hr_social_identity.cnss_number is distinct from excluded.cnss_number;
  end if;
  if found then
    insert into public.audit_logs(user_id, company_id, action, entity_type, entity_id, changed_fields)
    values (p_actor, p_company, 'UPDATE', 'workspace_hr_social_identity', p_employee, array['cnss_number']);
  end if;
end;
$$;

create or replace function public.guard_workspace_employment_start()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.hired_on > old.hired_on and exists (
    select 1 from public.workspace_employment_versions
    where company_id = old.company_id and employee_id = old.id and effective_on < new.hired_on
  ) then raise exception 'hr_employee_versions_outside_employment'; end if;
  return new;
end;
$$;

drop trigger if exists guard_workspace_employment_start on public.workspace_hr_employees;
create trigger guard_workspace_employment_start before update of hired_on on public.workspace_hr_employees
for each row execute function public.guard_workspace_employment_start();

revoke all on function public.read_workspace_employee_file(uuid, uuid, uuid),
  public.save_workspace_employment_version(uuid, uuid, uuid, uuid, uuid, jsonb),
  public.save_workspace_cnss_number(uuid, uuid, uuid, text),
  public.guard_workspace_employment_start()
from public, anon, authenticated;
grant execute on function public.read_workspace_employee_file(uuid, uuid, uuid),
  public.save_workspace_employment_version(uuid, uuid, uuid, uuid, uuid, jsonb),
  public.save_workspace_cnss_number(uuid, uuid, uuid, text)
to service_role;

create or replace function public.read_workspace_hr_as_of(p_company uuid, p_actor uuid, p_day date)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  snapshot jsonb;
begin
  snapshot := public.read_workspace_hr(p_company, p_actor, p_day, p_day);
  return snapshot || jsonb_build_object('employees', coalesce((
    select jsonb_agg(
      person.value || case when assignment.position is not null
        and (assignment.contract_end_on is null or assignment.contract_end_on >= p_day)
        then jsonb_build_object('current_assignment', jsonb_build_object('position', assignment.position, 'department', assignment.department))
        else '{}'::jsonb end order by person.ordinality
    )
    from jsonb_array_elements(snapshot->'employees') with ordinality as person(value, ordinality)
    left join lateral (
      select v.position, v.department, v.contract_end_on
      from public.workspace_employment_versions v
      where v.company_id = p_company and v.employee_id = (person.value->>'id')::uuid
        and v.effective_on <= p_day and (person.value->>'ended_on' is null or (person.value->>'ended_on')::date >= p_day)
      order by v.effective_on desc, v.revision desc limit 1
    ) assignment on true
  ), '[]'::jsonb));
end;
$$;

revoke all on function public.read_workspace_hr_as_of(uuid, uuid, date) from public, anon, authenticated;
grant execute on function public.read_workspace_hr_as_of(uuid, uuid, date) to service_role;

create or replace function public.read_workspace_linked_payroll_preparation(
  p_company uuid, p_actor uuid, p_month date, p_export boolean
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  snapshot jsonb;
  period_end date;
begin
  snapshot := public.read_workspace_payroll_preparation(p_company, p_actor, p_month, p_export);
  period_end := (p_month + interval '1 month')::date - 1;

  return snapshot || jsonb_build_object('employment', coalesce((
    select jsonb_agg(jsonb_build_object(
      'employee_id', e.id,
      'has_cnss', i.cnss_number is not null,
      'cnss_number', case when p_export then i.cnss_number end,
      'versions', coalesce((
        select jsonb_agg(to_jsonb(v) order by v.effective_on)
        from (
          select distinct on (c.effective_on) c.id, c.effective_on, c.contract_end_on, c.position,
            c.department, c.cost_center, c.gross_monthly_centimes
          from public.workspace_employment_versions c
          where c.company_id = p_company and c.employee_id = e.id and c.effective_on <= period_end
            and c.effective_on >= e.hired_on and (e.ended_on is null or c.effective_on <= e.ended_on)
            and (c.effective_on >= p_month or c.effective_on = (
              select max(prior.effective_on) from public.workspace_employment_versions prior
              where prior.company_id = c.company_id and prior.employee_id = c.employee_id and prior.effective_on < p_month
            ))
          order by c.effective_on, c.revision desc
        ) v
      ), '[]'::jsonb)
    ))
    from public.workspace_hr_employees e
    left join public.workspace_hr_social_identity i on i.company_id = e.company_id and i.employee_id = e.id
    where e.company_id = p_company and e.hired_on <= period_end and (e.ended_on is null or e.ended_on >= p_month)
  ), '[]'::jsonb));
end;
$$;

revoke all on function public.read_workspace_linked_payroll_preparation(uuid, uuid, date, boolean) from public, anon, authenticated;
grant execute on function public.read_workspace_linked_payroll_preparation(uuid, uuid, date, boolean) to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 172, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at
where public.app_schema_version.version <= excluded.version;

notify pgrst, 'reload schema';
