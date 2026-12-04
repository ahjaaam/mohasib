create table public.workspace_pcge_accounts (
  company_id uuid not null references public.companies(id) on delete cascade,
  code text not null check (code ~ '^[0-9]{4,20}$'),
  label text not null check (char_length(btrim(label)) between 1 and 120),
  primary key (company_id, code)
);

alter table public.workspace_pcge_accounts enable row level security;
revoke all on public.workspace_pcge_accounts from public, anon, authenticated;
grant select, insert on public.workspace_pcge_accounts to service_role;

create function public.workspace_pcge_snapshot(p_company uuid)
returns jsonb language sql stable security invoker set search_path = public as $$
  with business_day as (
    select (statement_timestamp() at time zone 'Africa/Casablanca')::date as today
  ), period as (
    select c.id, d.today, make_date(extract(year from d.today)::integer, 1, 1) as year_start,
      c.pilot_go_live_date
    from public.companies c cross join business_day d
    where c.id = p_company and c.is_suspended is not true
  ), bounds as (
    select *, greatest(year_start, pilot_go_live_date) as start_day from period
  ), movements as (
    select e.compte as code, max(nullif(btrim(e.compte_label), '')) as label,
      coalesce(sum(e.debit), 0) as debit, coalesce(sum(e.credit), 0) as credit
    from bounds b
    join public.ecritures_comptables e on e.company_id = b.id
    where e.dossier_id is null and e.is_validated is true
      and e.date_ecriture between b.start_day and b.today
    group by e.compte
  ), custom as (
    select a.code, a.label from public.workspace_pcge_accounts a where a.company_id = p_company
  ), accounts as (
    select coalesce(c.code, m.code) as code, coalesce(c.label, m.label) as label,
      coalesce(m.debit, 0) as debit, coalesce(m.credit, 0) as credit,
      coalesce(m.debit, 0) - coalesce(m.credit, 0) as balance,
      c.code is not null as custom
    from movements m full join custom c using (code)
  )
  select jsonb_build_object(
    'yearStart', b.year_start, 'startDay', b.start_day, 'today', b.today,
    'accounts', coalesce((select jsonb_agg(to_jsonb(a) order by a.code) from accounts a), '[]'::jsonb)
  ) from bounds b;
$$;

revoke all on function public.workspace_pcge_snapshot(uuid) from public, anon, authenticated;
grant execute on function public.workspace_pcge_snapshot(uuid) to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 175, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at
where public.app_schema_version.version <= excluded.version;

notify pgrst, 'reload schema';
