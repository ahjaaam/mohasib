create function public.workspace_financial_statements(
  p_company uuid, p_start date, p_end date, p_account text default null, p_offset integer default 0
)
returns jsonb
language sql stable security invoker set search_path = public as $$
  with scope as (
    select id, raison_sociale, pilot_go_live_date
    from public.companies
    where id = p_company and is_suspended is not true
      and p_end >= p_start
      and p_end < (p_start + interval '1 year')::date
      and p_end <= (statement_timestamp() at time zone 'Africa/Casablanca')::date
  ), periods as (
    select v.key, v.start_day, v.end_day, s.id, s.pilot_go_live_date
    from scope s cross join lateral (values
      ('current', p_start, p_end),
      ('previousCpc', (p_start - interval '1 year')::date, (p_end - interval '1 year')::date),
      ('previousBalance', (p_start - interval '1 year')::date, p_start - 1)
    ) v(key, start_day, end_day)
  ), entries as (
    select p.key, e.company_id, e.id, e.date_ecriture, e.journal, e.numero_piece, e.libelle,
      e.compte, e.compte_label, e.debit, e.credit, e.is_validated
    from periods p
    join public.ecritures_comptables e on e.company_id = p.id
      and e.dossier_id is null
      and e.date_ecriture between p.start_day and p.end_day
  ), accounts as (
    select e.key, e.compte as code, coalesce(a.label, max(nullif(btrim(e.compte_label), ''))) as label,
      coalesce(sum(e.debit), 0)::text as debit, coalesce(sum(e.credit), 0)::text as credit,
      count(*) as lines
    from entries e
    left join public.workspace_pcge_accounts a on a.company_id = e.company_id and a.code = e.compte
    where e.is_validated is true
    group by e.key, e.compte, a.label
  ), reports as (
    select p.key, jsonb_build_object(
      'start', p.start_day, 'end', p.end_day,
      'partialHistory', coalesce(p.pilot_go_live_date > p.start_day, false),
      'openingLines', (select count(*) from entries e where e.key = p.key and e.is_validated is true
        and e.date_ecriture = p.start_day and e.journal = 'AN' and e.compte ~ '^[1-5]'),
      'pendingLines', (select count(*) from entries e where e.key = p.key and e.is_validated is not true),
      'accounts', coalesce((select jsonb_agg(to_jsonb(a) - 'key' order by a.code) from accounts a where a.key = p.key), '[]'::jsonb)
    ) as report
    from periods p
  ), evidence as (
    select e.id, e.date_ecriture as date, e.journal, e.numero_piece as piece, e.libelle as label,
      coalesce(e.debit, 0)::text as debit, coalesce(e.credit, 0)::text as credit
    from entries e where e.key = 'current' and e.compte = p_account and e.is_validated is true
    order by e.date_ecriture, e.id limit 100 offset greatest(0, p_offset)
  )
  select jsonb_object_agg(key, report) || jsonb_build_object(
    'companyName', (select raison_sociale from scope),
    'evidence', coalesce((select jsonb_agg(to_jsonb(e) order by e.date, e.id) from evidence e), '[]'::jsonb)
  ) from reports;
$$;

revoke all on function public.workspace_financial_statements(uuid, date, date, text, integer) from public, anon, authenticated;
grant execute on function public.workspace_financial_statements(uuid, date, date, text, integer) to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 177, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at
where public.app_schema_version.version <= excluded.version;

notify pgrst, 'reload schema';
