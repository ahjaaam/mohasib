create table public.dashboard_tasks (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  description text not null default '' check (char_length(description) <= 4000),
  due_date date,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index dashboard_tasks_user_due on public.dashboard_tasks(user_id, due_date, created_at);
alter table public.dashboard_tasks enable row level security;
revoke all on public.dashboard_tasks from public, anon, authenticated;
grant select, insert, update on public.dashboard_tasks to authenticated;
create policy dashboard_tasks_select on public.dashboard_tasks for select to authenticated using (user_id = (select auth.uid()));
create policy dashboard_tasks_insert on public.dashboard_tasks for insert to authenticated with check (user_id = (select auth.uid()));
create policy dashboard_tasks_update on public.dashboard_tasks for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 150, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
