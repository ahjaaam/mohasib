create table public.chat_saved_prompts (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  prompt text not null check (char_length(btrim(prompt)) between 1 and 4000),
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index chat_saved_prompts_recent on public.chat_saved_prompts (user_id, created_at desc, id desc);

alter table public.chat_saved_prompts enable row level security;
revoke all on public.chat_saved_prompts from public, anon, authenticated;
grant select, insert on public.chat_saved_prompts to authenticated;

create policy chat_saved_prompts_select on public.chat_saved_prompts for select to authenticated
  using (user_id = (select auth.uid()));
create policy chat_saved_prompts_insert on public.chat_saved_prompts for insert to authenticated
  with check (user_id = (select auth.uid()));

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 174, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at
where public.app_schema_version.version <= excluded.version;

notify pgrst, 'reload schema';
