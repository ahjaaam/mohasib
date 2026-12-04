-- Server-owned, scoped conversation state. No browser/model may write memory directly.
create table public.chat_conversation_context (
  scope_key text primary key,
  conversation_id uuid not null references public.chat_conversations(id) on delete cascade,
  actor_id uuid not null references auth.users(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  dossier_id uuid references public.dossiers(id) on delete cascade,
  state jsonb not null default '{}'::jsonb,
  turn_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index chat_conversation_context_conversation on public.chat_conversation_context(conversation_id);
alter table public.chat_conversation_context enable row level security;
revoke all on public.chat_conversation_context from anon, authenticated;
grant all on public.chat_conversation_context to service_role;

create function public.remember_chat_context(
  p_scope_key text, p_conversation_id uuid, p_actor_id uuid, p_owner_id uuid,
  p_company_id uuid, p_dossier_id uuid, p_patch jsonb, p_turn_at timestamptz
) returns jsonb language sql set search_path = public as $$
  insert into public.chat_conversation_context(scope_key, conversation_id, actor_id, owner_id, company_id, dossier_id, state, turn_at, updated_at)
  values (p_scope_key, p_conversation_id, p_actor_id, p_owner_id, p_company_id, p_dossier_id, p_patch, p_turn_at, now())
  on conflict (scope_key) do update
    set state = chat_conversation_context.state || excluded.state,
        updated_at = now(), turn_at = excluded.turn_at
    where chat_conversation_context.turn_at <= excluded.turn_at
      and chat_conversation_context.actor_id = excluded.actor_id
      and chat_conversation_context.owner_id = excluded.owner_id
      and chat_conversation_context.company_id = excluded.company_id
      and chat_conversation_context.dossier_id is not distinct from excluded.dossier_id
      and chat_conversation_context.conversation_id = excluded.conversation_id
  returning state;
$$;
revoke all on function public.remember_chat_context(text, uuid, uuid, uuid, uuid, uuid, jsonb, timestamptz) from public, anon, authenticated;
grant execute on function public.remember_chat_context(text, uuid, uuid, uuid, uuid, uuid, jsonb, timestamptz) to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 133, now()) on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
