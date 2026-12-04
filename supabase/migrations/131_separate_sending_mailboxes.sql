-- Outgoing mailboxes are independent of the existing document-import mailboxes.
-- Never infer/copy a sending account from receiving credentials.
alter table public.companies
  add column if not exists gmail_send_email text,
  add column if not exists gmail_send_token_encrypted text,
  add column if not exists gmail_send_connected_at timestamptz,
  add column if not exists outlook_send_email text,
  add column if not exists outlook_send_token_encrypted text,
  add column if not exists outlook_send_connected_at timestamptz;
alter table public.dossiers
  add column if not exists gmail_send_email text,
  add column if not exists gmail_send_token_encrypted text,
  add column if not exists gmail_send_connected_at timestamptz,
  add column if not exists outlook_send_email text,
  add column if not exists outlook_send_token_encrypted text,
  add column if not exists outlook_send_connected_at timestamptz;
insert into public.app_schema_version(singleton, version, applied_at)
values (true, 131, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
