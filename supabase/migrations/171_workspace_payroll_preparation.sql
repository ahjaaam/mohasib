create table if not exists public.workspace_payroll_inputs (
  company_id uuid not null,
  employee_id uuid not null,
  month date not null check (extract(day from month) = 1),
  revision integer not null default 1,
  base_centimes bigint check (base_centimes between 0 and 999999999999),
  bonus_centimes bigint not null check (bonus_centimes between 0 and 999999999999),
  commission_centimes bigint not null check (commission_centimes between 0 and 999999999999),
  advance_centimes bigint not null check (advance_centimes between 0 and 999999999999),
  regular_hours integer not null check (regular_hours >= 0),
  day_overtime integer not null check (day_overtime >= 0),
  night_overtime integer not null check (night_overtime >= 0),
  rest_overtime integer not null check (rest_overtime >= 0),
  holiday_overtime integer not null check (holiday_overtime >= 0),
  check (regular_hours::bigint + day_overtime + night_overtime + rest_overtime + holiday_overtime
    <= ((month + interval '1 month')::date - month) * 2400),
  primary key (company_id, month, employee_id),
  foreign key (company_id, employee_id) references public.workspace_hr_employees(company_id, id)
);

alter table public.workspace_payroll_inputs enable row level security;
revoke all on public.workspace_payroll_inputs from public, anon, authenticated;
grant select, insert, update on public.workspace_payroll_inputs to service_role;

create or replace function public.read_workspace_payroll_preparation(
  p_company uuid, p_actor uuid, p_month date, p_export boolean
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  snapshot jsonb;
  period_end date;
begin
  if p_month is null or extract(day from p_month) <> 1 or p_export is null then
    raise exception 'hr_period_invalid';
  end if;
  period_end := (p_month + interval '1 month')::date - 1;
  snapshot := public.read_workspace_hr(p_company, p_actor, p_month, period_end);
  insert into public.audit_logs(user_id, company_id, action, entity_type)
  values (p_actor, p_company, case when p_export then 'EXPORT' else 'READ' end, 'workspace_payroll_preparation');

  return snapshot || jsonb_build_object('inputs', coalesce((
    select jsonb_agg(to_jsonb(i) - 'company_id' - 'month' order by i.employee_id)
    from public.workspace_payroll_inputs i
    join public.workspace_hr_employees e on e.id = i.employee_id and e.company_id = i.company_id
    where i.company_id = p_company and i.month = p_month
      and e.hired_on <= period_end and (e.ended_on is null or e.ended_on >= p_month)
  ), '[]'::jsonb));
end;
$$;

create or replace function public.save_workspace_payroll_inputs(
  p_company uuid, p_actor uuid, p_employee uuid, p_month date, p_revision integer, p_values jsonb
) returns void language plpgsql security invoker set search_path = '' as $$
declare
  employee public.workspace_hr_employees%rowtype;
  entry public.workspace_payroll_inputs%rowtype;
  current_entry public.workspace_payroll_inputs%rowtype;
begin
  perform public.assert_workspace_hr_owner(p_company, p_actor, true);
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'hr_period_invalid'; end if;

  select * into employee from public.workspace_hr_employees
  where company_id = p_company and id = p_employee for update;
  if not found or employee.hired_on >= (p_month + interval '1 month')::date or employee.ended_on < p_month then
    raise exception 'hr_employee_outside_period';
  end if;

  entry := jsonb_populate_record(null::public.workspace_payroll_inputs, p_values);
  entry.company_id := p_company;
  entry.employee_id := p_employee;
  entry.month := p_month;

  select * into current_entry from public.workspace_payroll_inputs
  where company_id = p_company and employee_id = p_employee and month = p_month;

  if found then
    entry.revision := current_entry.revision;
    if entry is not distinct from current_entry then return; end if;
    if p_revision is distinct from current_entry.revision then raise exception 'payroll_inputs_conflict'; end if;
    update public.workspace_payroll_inputs
      set base_centimes = entry.base_centimes, bonus_centimes = entry.bonus_centimes,
          commission_centimes = entry.commission_centimes, advance_centimes = entry.advance_centimes,
          regular_hours = entry.regular_hours, day_overtime = entry.day_overtime, night_overtime = entry.night_overtime,
          rest_overtime = entry.rest_overtime, holiday_overtime = entry.holiday_overtime, revision = revision + 1
      where company_id = p_company and employee_id = p_employee and month = p_month;
  else
    if p_revision is not null then raise exception 'payroll_inputs_conflict'; end if;
    entry.revision := 1;
    insert into public.workspace_payroll_inputs values (entry.*);
  end if;

  insert into public.audit_logs(user_id, company_id, action, entity_type, entity_id)
  values (p_actor, p_company, case when p_revision is null then 'CREATE' else 'UPDATE' end, 'workspace_payroll_inputs', p_employee);
end;
$$;

revoke all on function public.read_workspace_payroll_preparation(uuid, uuid, date, boolean),
  public.save_workspace_payroll_inputs(uuid, uuid, uuid, date, integer, jsonb) from public, anon, authenticated;
grant execute on function public.read_workspace_payroll_preparation(uuid, uuid, date, boolean),
  public.save_workspace_payroll_inputs(uuid, uuid, uuid, date, integer, jsonb) to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 171, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at
where public.app_schema_version.version <= excluded.version;

notify pgrst, 'reload schema';
