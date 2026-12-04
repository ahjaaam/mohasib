-- OAuth providers do not supply a contact phone. Collect it after the OAuth
-- callback; retain the existing boundary requirement for password signups.
create or replace function public.require_signup_phone()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if nullif(btrim(coalesce(new.raw_user_meta_data->>'phone', '')), '') is null then
    if new.raw_app_meta_data->>'provider' in ('google', 'azure') then
      return new;
    end if;
    raise exception 'Le numéro de téléphone est obligatoire.';
  end if;
  new.raw_user_meta_data := jsonb_set(coalesce(new.raw_user_meta_data, '{}'::jsonb),
    '{phone}', to_jsonb(btrim(new.raw_user_meta_data->>'phone')), true);
  return new;
end;
$$;

-- Finish social signups atomically without changing approval or paid plans.
-- Only the server may call this function, after validating the current user.
create or replace function public.complete_social_signup(p_user_id uuid, p_profile jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  account auth.users%rowtype;
  account_type text := p_profile->>'user_type';
  account_name text := coalesce(nullif(p_profile->>'company', ''), p_profile->>'full_name');
  v_company_id uuid;
begin
  select * into account from auth.users where id = p_user_id for update;
  if account.id is null
    or not (coalesce(account.raw_app_meta_data->'providers', '[]'::jsonb) ?| array['google', 'azure'])
    or coalesce((account.raw_app_meta_data->>'social_signup_complete')::boolean, false)
    or (coalesce(account.raw_user_meta_data->>'phone', '') <> '' and coalesce(account.raw_user_meta_data->>'user_type', '') <> '')
    or coalesce(account.raw_user_meta_data->>'invited_member', 'false') = 'true'
    or coalesce(account.raw_user_meta_data->>'invitation_token', '') <> '' then
    raise exception 'Social profile cannot be changed through onboarding';
  end if;
  if account_type not in ('entrepreneur', 'fiduciaire')
    or coalesce(p_profile->>'full_name', '') = ''
    or coalesce(p_profile->>'phone', '') = ''
    or coalesce(p_profile->>'account_mode', '') not in ('full', 'invoicing')
    or (p_profile->>'account_mode' = 'invoicing' and account_type <> 'entrepreneur') then
    raise exception 'Invalid signup profile';
  end if;

  update auth.users set
    raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || p_profile,
    raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"social_signup_complete":true}'::jsonb
  where id = p_user_id;

  update public.users set full_name = p_profile->>'full_name',
    company = account_name, phone = p_profile->>'phone'
  where id = p_user_id;

  -- Automatic activation already creates a default company. Manual approval
  -- creates it later using the completed auth metadata instead.
  update public.companies set raison_sociale = account_name,
    phone = p_profile->>'phone', user_type = account_type
  where user_id = p_user_id
  returning id into v_company_id;
  -- Updating user_type runs the existing invoicing-free-plan trigger. Paid
  -- subscriptions and their existing trial dates are preserved.

  if v_company_id is not null then
    update public.user_memberships set
      role_name = case when account_type = 'fiduciaire' then 'cabinet_owner' else 'owner' end
    where user_id = p_user_id and company_id = v_company_id
      and role_name in ('owner', 'cabinet_owner');

    if account_type = 'fiduciaire' then
      insert into public.cabinets (user_id, nom_cabinet, email, telephone)
      values (p_user_id, account_name, account.email, p_profile->>'phone')
      on conflict (user_id) do update set nom_cabinet = excluded.nom_cabinet,
        email = excluded.email, telephone = excluded.telephone;
    end if;
  end if;

  update public.fiduciaire_waitlist set nom = p_profile->>'full_name',
    telephone = p_profile->>'phone', entreprise = account_name,
    track = case when account_type = 'fiduciaire' then 'comptable' else 'entrepreneur' end
  where auth_user_id = p_user_id and request_kind = 'signup';
end;
$$;

revoke all on function public.complete_social_signup(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.complete_social_signup(uuid, jsonb) to service_role;
notify pgrst, 'reload schema';

-- Keep the shared schema health marker aligned with the ordered migrations.
insert into public.app_schema_version(singleton, version, applied_at)
values (true, 130, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
