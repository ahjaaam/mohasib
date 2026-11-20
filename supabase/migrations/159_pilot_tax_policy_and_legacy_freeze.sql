alter table public.companies alter column tva_tax_point drop default, alter column tva_tax_point drop not null;
alter table public.dossiers alter column tva_tax_point drop default, alter column tva_tax_point drop not null;

revoke insert, update, delete on public.dossier_ecritures from anon, authenticated;
revoke insert, update, delete on public.company_tax_policies, public.company_vat_rates from anon, authenticated;

create function public.save_pilot_tax_policy(
  p_company uuid, p_tax_point text, p_rounding text, p_go_live date,
  p_rate_code text, p_valid_from date, p_rate numeric
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.companies where id = p_company and user_id = auth.uid()
  ) then raise exception 'company_tax_policy_forbidden'; end if;
  if p_rounding is null or p_rounding not in ('rate_bucket','line')
    or (p_tax_point is not null and p_tax_point not in ('cash','debit'))
    or num_nonnulls(p_rate_code,p_valid_from,p_rate) not in (0,3)
    or (p_rate_code is not null and length(btrim(p_rate_code)) not between 1 and 60)
    or (p_rate is not null and (p_rate not between 0 and 100 or round(p_rate,2) <> p_rate))
  then raise exception 'company_tax_policy_invalid'; end if;

  update public.companies set pilot_go_live_date = p_go_live where id = p_company;
  insert into public.company_tax_policies(company_id,tax_point,rounding_policy)
  values(p_company,p_tax_point,p_rounding)
  on conflict(company_id) do update
  set tax_point=excluded.tax_point,rounding_policy=excluded.rounding_policy,accountant_confirmed_at=null;

  if p_rate_code is not null then
    insert into public.company_vat_rates(company_id,rate_code,valid_from,rate)
    values(p_company,btrim(p_rate_code),p_valid_from,p_rate)
    on conflict(company_id,rate_code,valid_from) do update set rate=excluded.rate;
  end if;
end;
$$;
revoke all on function public.save_pilot_tax_policy(uuid,text,text,date,text,date,numeric) from public, anon;
grant execute on function public.save_pilot_tax_policy(uuid,text,text,date,text,date,numeric) to authenticated;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 159, now()) on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
