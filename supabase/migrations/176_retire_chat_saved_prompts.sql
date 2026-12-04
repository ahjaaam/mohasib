revoke all on public.chat_saved_prompts from public, anon, authenticated;
drop policy if exists chat_saved_prompts_select on public.chat_saved_prompts;
drop policy if exists chat_saved_prompts_insert on public.chat_saved_prompts;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 176, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at
where public.app_schema_version.version <= excluded.version;

notify pgrst, 'reload schema';
