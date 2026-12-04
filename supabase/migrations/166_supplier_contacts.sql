create table public.supplier_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  email text check (char_length(email) <= 254),
  phone text check (char_length(phone) <= 50)
);

create unique index supplier_contacts_owner_name_idx
  on public.supplier_contacts (user_id, lower(regexp_replace(btrim(name), '[[:space:]]+', ' ', 'g')));

alter table public.supplier_contacts enable row level security;

revoke all on public.supplier_contacts from anon, authenticated;
grant select, insert on public.supplier_contacts to authenticated;

create policy "Read supplier contacts"
  on public.supplier_contacts for select to authenticated
  using (user_id = (select auth.uid()) or public.member_has_permission('document', 'read', user_id, null));

create policy "Create supplier contacts"
  on public.supplier_contacts for insert to authenticated
  with check (
    user_id = (select auth.uid())
    or (
      public.member_has_permission('document', 'read', user_id, null)
      and public.member_has_permission('document', 'create', user_id, null)
    )
  );

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 166, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
