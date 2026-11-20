create table public.accounting_reversals (
  id uuid primary key,
  company_id uuid references public.companies(id),
  dossier_id uuid references public.dossiers(id),
  original_type text not null,
  original_id uuid not null,
  correction_date date not null,
  reason text not null check (length(btrim(reason)) between 1 and 500),
  actor_id uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  check (num_nonnulls(company_id,dossier_id) = 1),
  unique nulls not distinct (company_id,dossier_id,original_type,original_id)
);
alter table public.accounting_reversals enable row level security;
revoke all on public.accounting_reversals from public, anon, authenticated;

create function public.protect_pilot_posted_line()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  cutoff date;
begin
  if old.is_validated is true then
    if old.dossier_id is not null then
      select c.pilot_go_live_date into cutoff
      from public.dossiers d join public.companies c on c.user_id=d.fiduciaire_user_id
      where d.id=old.dossier_id;
    else
      select pilot_go_live_date into cutoff from public.companies where id=old.company_id;
    end if;
    if cutoff is not null and old.date_ecriture >= cutoff then
      raise exception 'posted_ledger_requires_reversal';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.protect_pilot_posted_line() from public, anon, authenticated;
create trigger protect_pilot_posted_line before update or delete on public.ecritures_comptables
for each row execute function public.protect_pilot_posted_line();

create function public.protect_pilot_go_live()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.pilot_go_live_date is distinct from new.pilot_go_live_date
    and old.pilot_go_live_date is not null
    and exists (
      select 1 from public.ecritures_comptables e
      where e.is_validated and e.date_ecriture >= old.pilot_go_live_date
        and (e.company_id = old.id or exists (
          select 1 from public.dossiers d where d.id = e.dossier_id and d.fiduciaire_user_id = old.user_id
        ))
    ) then raise exception 'pilot_go_live_cannot_change_after_posting'; end if;
  return new;
end;
$$;
revoke all on function public.protect_pilot_go_live() from public, anon, authenticated;
create trigger protect_pilot_go_live before update of pilot_go_live_date on public.companies
for each row execute function public.protect_pilot_go_live();

create function public.reverse_pilot_booking(
  p_request uuid, p_company uuid, p_dossier uuid, p_source_type text, p_source_id uuid, p_date date, p_reason text
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  actor uuid := auth.uid();
  owner_id uuid;
  cutoff date;
  prior public.accounting_reversals%rowtype;
  entries jsonb;
  latest_original_date date;
begin
  if actor is null or p_request is null or p_source_id is null or p_date is null
    or num_nonnulls(p_company,p_dossier) <> 1
    or p_source_type is null or p_source_type in ('','reversal')
    or p_reason is null or length(btrim(p_reason)) not between 1 and 500 then
    raise exception 'accounting_reversal_invalid';
  end if;
  if p_dossier is not null then
    select d.fiduciaire_user_id,c.pilot_go_live_date into owner_id,cutoff
    from public.dossiers d join public.companies c on c.user_id=d.fiduciaire_user_id where d.id=p_dossier;
  else
    select user_id,pilot_go_live_date into owner_id,cutoff from public.companies where id=p_company;
  end if;
  if owner_id is null or (owner_id <> actor and not public.member_has_permission('accounting','create',owner_id,p_dossier)) then
    raise exception 'accounting_reversal_forbidden';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_request::text,161));
  select * into prior from public.accounting_reversals where id=p_request;
  if found then
    if prior.company_id is distinct from p_company or prior.dossier_id is distinct from p_dossier
      or prior.original_type <> p_source_type or prior.original_id <> p_source_id
      or prior.correction_date <> p_date or prior.reason <> btrim(p_reason) then
      raise exception 'accounting_reversal_replay_conflict';
    end if;
    return prior.id;
  end if;

  if cutoff is null or p_date < cutoff or p_date > (statement_timestamp() at time zone 'Africa/Casablanca')::date
    then raise exception 'accounting_reversal_outside_pilot'; end if;
  perform public.assert_financial_period_open(p_company,p_dossier,p_date);
  select jsonb_agg(jsonb_build_object(
    'source_type','reversal','source_id',p_request,'journal',e.journal,'compte',e.compte,
    'compte_label',e.compte_label,'date_ecriture',p_date,'libelle','Extourne — ' || coalesce(e.libelle,''),
    'numero_piece',e.numero_piece,'debit',e.credit,'credit',e.debit
  ) order by e.id),max(e.date_ecriture)
  into entries,latest_original_date from public.ecritures_comptables e
  where e.company_id is not distinct from p_company and e.dossier_id is not distinct from p_dossier
    and e.source_type=p_source_type and e.source_id=p_source_id and e.is_validated
    and e.date_ecriture >= cutoff;
  if entries is null or p_date < latest_original_date then raise exception 'accounting_reversal_invalid_original'; end if;

  insert into public.accounting_reversals(id,company_id,dossier_id,original_type,original_id,correction_date,reason,actor_id)
  values(p_request,p_company,p_dossier,p_source_type,p_source_id,p_date,btrim(p_reason),actor);
  if not public.book_accounting_entries(p_company,p_dossier,'reversal',p_request,entries) then
    raise exception 'accounting_reversal_booking_conflict';
  end if;
  insert into public.audit_logs(user_id,company_id,dossier_id,action,entity_type,entity_id,new_values)
  values(actor,p_company,p_dossier,'REVERSE_ACCOUNTING_BOOKING','accounting_reversal',p_request,
    jsonb_build_object('originalType',p_source_type,'originalId',p_source_id,'date',p_date,'reason',btrim(p_reason)));
  return p_request;
end;
$$;
revoke all on function public.reverse_pilot_booking(uuid,uuid,uuid,text,uuid,date,text) from public, anon;
grant execute on function public.reverse_pilot_booking(uuid,uuid,uuid,text,uuid,date,text) to authenticated;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 161, now()) on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
