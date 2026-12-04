insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('workspace-payslips', 'workspace-payslips', false, 4194304, array['application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.workspace_payslips (
  id uuid primary key,
  company_id uuid not null,
  employee_id uuid not null,
  month date not null check (extract(day from month) = 1),
  version integer not null check (version >= 1),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  correction_reason text check (length(btrim(correction_reason)) between 1 and 250),
  archived_at timestamptz not null default now(),
  archived_by uuid not null references auth.users(id),
  check ((version = 1 and correction_reason is null) or (version > 1 and correction_reason is not null)),
  unique (company_id, month, employee_id, version),
  foreign key (company_id, employee_id) references public.workspace_hr_employees(company_id, id)
);

alter table public.workspace_payslips enable row level security;
revoke all on public.workspace_payslips from public, anon, authenticated;
grant select, insert on public.workspace_payslips to service_role;

create or replace function public.read_workspace_payslip_register(p_company uuid, p_actor uuid, p_month date)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  snapshot jsonb;
begin
  snapshot := public.read_workspace_linked_payroll_preparation(p_company, p_actor, p_month, false);
  insert into public.audit_logs(user_id, company_id, action, entity_type)
  values (p_actor, p_company, 'READ', 'workspace_payslip_register');

  return snapshot || jsonb_build_object('payslips', coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'employee_id', s.employee_id, 'version', s.version,
      'archived_at', s.archived_at, 'correction_reason', s.correction_reason) order by s.version desc)
    from public.workspace_payslips s where s.company_id = p_company and s.month = p_month
  ), '[]'::jsonb));
end;
$$;

create or replace function public.archive_workspace_payslip(
  p_company uuid, p_actor uuid, p_employee uuid, p_month date, p_id uuid, p_previous uuid, p_sha256 text, p_reason text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  employee public.workspace_hr_employees%rowtype;
  prior public.workspace_payslips%rowtype;
begin
  perform public.assert_workspace_hr_owner(p_company, p_actor, true);
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'hr_period_invalid'; end if;
  select * into employee from public.workspace_hr_employees
  where company_id = p_company and id = p_employee for update;
  if not found then raise exception 'hr_employee_outside_period'; end if;

  select * into prior from public.workspace_payslips where company_id = p_company
    and employee_id = p_employee and month = p_month order by version desc limit 1;
  if prior.sha256 = p_sha256 then return prior.id; end if;
  if prior.id is distinct from p_previous then raise exception 'payslip_version_conflict'; end if;
  if prior.id is null and (employee.hired_on >= (p_month + interval '1 month')::date or employee.ended_on < p_month)
  then raise exception 'hr_employee_outside_period'; end if;
  if prior.id is not null and nullif(btrim(p_reason), '') is null then raise exception 'payslip_reason_required'; end if;

  insert into public.workspace_payslips (id, company_id, employee_id, month, version, sha256, correction_reason, archived_by)
  values (p_id, p_company, p_employee, p_month, coalesce(prior.version, 0) + 1, p_sha256,
    case when prior.id is not null then btrim(p_reason) end, p_actor);
  insert into public.audit_logs(user_id, company_id, action, entity_type, entity_id)
  values (p_actor, p_company, case when prior.id is null then 'CREATE' else 'UPDATE' end, 'workspace_payslip', p_id);
  return p_id;
end;
$$;

create or replace function public.read_workspace_payslip_file(p_company uuid, p_actor uuid, p_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  slip public.workspace_payslips%rowtype;
begin
  perform public.assert_workspace_hr_owner(p_company, p_actor, false);
  select * into slip from public.workspace_payslips where company_id = p_company and id = p_id;
  if not found then return null; end if;

  insert into public.audit_logs(user_id, company_id, action, entity_type, entity_id)
  values (p_actor, p_company, 'DOWNLOAD', 'workspace_payslip', p_id);
  return jsonb_build_object('employee_id', slip.employee_id, 'month', slip.month, 'sha256', slip.sha256, 'version', slip.version);
end;
$$;

revoke all on function public.read_workspace_payslip_register(uuid, uuid, date),
  public.archive_workspace_payslip(uuid, uuid, uuid, date, uuid, uuid, text, text),
  public.read_workspace_payslip_file(uuid, uuid, uuid)
from public, anon, authenticated;
grant execute on function public.read_workspace_payslip_register(uuid, uuid, date),
  public.archive_workspace_payslip(uuid, uuid, uuid, date, uuid, uuid, text, text),
  public.read_workspace_payslip_file(uuid, uuid, uuid)
to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 173, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at
where public.app_schema_version.version <= excluded.version;

notify pgrst, 'reload schema';
