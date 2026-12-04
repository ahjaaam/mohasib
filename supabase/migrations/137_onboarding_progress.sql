-- Anonymous visitors can write only through the rate-limited server endpoint.
-- The per-attempt bearer token is stored hashed and never shown in admin views.
create table public.onboarding_attempts (
  id uuid primary key,
  token_hash text not null,
  revision integer not null,
  step smallint not null check (step between 1 and 3),
  completed_at timestamptz,
  profile jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  notification_claimed_at timestamptz,
  notified_at timestamptz
);
alter table public.onboarding_attempts enable row level security;
revoke all on public.onboarding_attempts from anon, authenticated;
grant all on public.onboarding_attempts to service_role;
create index onboarding_stalled_idx on public.onboarding_attempts(updated_at)
  where completed_at is null and notified_at is null;

create function public.save_onboarding_progress(p_id uuid, p_token_hash text, p_revision integer,
  p_step smallint, p_completed boolean, p_profile jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.onboarding_attempts(id, token_hash, revision, step, completed_at, profile)
  values (p_id, p_token_hash, p_revision, p_step, case when p_completed then now() end, p_profile)
  on conflict (id) do update set revision = excluded.revision, step = excluded.step,
    profile = excluded.profile, updated_at = now(),
    completed_at = case when p_completed then now() end
  where onboarding_attempts.token_hash = p_token_hash
    and onboarding_attempts.revision < p_revision and onboarding_attempts.completed_at is null;
  if not found then
    -- Completed attempts are immutable; retries are harmless.
    if not exists(select 1 from public.onboarding_attempts where id = p_id and token_hash = p_token_hash) then
      raise exception 'Invalid onboarding token';
    end if;
  end if;
end;
$$;

-- Completion is recorded in the same transaction as account creation/profile
-- completion, so closing the browser cannot create a false interruption alert.
create function public.complete_onboarding_attempt()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.onboarding_attempts set completed_at = coalesce(completed_at, now()),
    step = 3, updated_at = now(),
    profile = profile || jsonb_build_object(
      'full_name', new.raw_user_meta_data->>'full_name', 'email', new.email,
      'phone', new.raw_user_meta_data->>'phone', 'company', new.raw_user_meta_data->>'company',
      'requested_package', new.raw_user_meta_data->>'requested_package',
      'billing_period', new.raw_user_meta_data->>'billing_period',
      'role', new.raw_user_meta_data->>'role', 'organization_size', new.raw_user_meta_data->>'organization_size',
      'monthly_volume', new.raw_user_meta_data->>'monthly_volume',
      'needs', case when jsonb_typeof(new.raw_user_meta_data->'needs') = 'array' then new.raw_user_meta_data->'needs' else '[]'::jsonb end,
      'other_need', new.raw_user_meta_data->>'other_need'
    )
  where id::text = new.raw_user_meta_data->>'onboarding_attempt_id';
  return new;
end;
$$;
revoke all on function public.complete_onboarding_attempt() from public, anon, authenticated;
create trigger complete_onboarding_attempt after insert or update of raw_user_meta_data
  on auth.users for each row
  when (new.raw_user_meta_data->>'onboarding_attempt_id' is not null)
  execute function public.complete_onboarding_attempt();

create function public.claim_stalled_onboarding()
returns setof public.onboarding_attempts language sql security definer set search_path = public as $$
  -- Account creation is authoritative even if the final browser save was lost.
  update public.onboarding_attempts a set completed_at = now()
  where a.completed_at is null and exists (
    select 1 from auth.users u where u.raw_user_meta_data->>'onboarding_attempt_id' = a.id::text
  );
  update public.onboarding_attempts set notification_claimed_at = now()
  where id in (
    select id from public.onboarding_attempts
    where completed_at is null and notified_at is null and updated_at < now() - interval '30 minutes'
      and (notification_claimed_at is null or notification_claimed_at < now() - interval '15 minutes')
    order by updated_at limit 50 for update skip locked
  ) returning *;
$$;
revoke all on function public.save_onboarding_progress(uuid,text,integer,smallint,boolean,jsonb) from public, anon, authenticated;
revoke all on function public.claim_stalled_onboarding() from public, anon, authenticated;
grant execute on function public.save_onboarding_progress(uuid,text,integer,smallint,boolean,jsonb) to service_role;
grant execute on function public.claim_stalled_onboarding() to service_role;
insert into public.app_schema_version(singleton, version, applied_at) values (true, 137, now())
on conflict(singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
