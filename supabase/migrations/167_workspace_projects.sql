create table public.workspace_projects (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  description text not null default '' check (char_length(description) <= 4000),
  status text not null default 'draft' check (status in ('draft', 'in_progress', 'closed')),
  assignee_id uuid references auth.users(id) on delete set null,
  deadline date,
  estimate numeric(12,2) check (estimate >= 0),
  created_at timestamptz not null default now()
);

create index workspace_projects_company_idx on public.workspace_projects (company_id, created_at desc, id);
create index workspace_projects_assignee_idx on public.workspace_projects (assignee_id);

create table public.workspace_project_entries (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.workspace_projects(id) on delete cascade,
  kind text not null check (kind in ('task', 'time', 'expense')),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  entry_date date,
  hours numeric(7,2),
  cost numeric(12,2) not null check (cost >= 0),
  billable_value numeric(12,2) not null check (billable_value >= 0),
  completed boolean not null default false,
  created_at timestamptz not null default now(),
  check ((kind = 'time' and hours is not null and hours > 0) or (kind <> 'time' and hours is null)),
  check (kind = 'task' or (entry_date is not null and completed = false))
);

create index workspace_project_entries_project_idx on public.workspace_project_entries (project_id, created_at, id);

create table public.workspace_project_links (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.workspace_projects(id) on delete cascade,
  kind text not null check (kind in ('client', 'supplier', 'invoice', 'quote', 'purchase_order')),
  target_id uuid not null,
  unique (project_id, kind, target_id)
);

-- An invoice's revenue belongs to one project.
create unique index workspace_project_invoice_idx
  on public.workspace_project_links (target_id) where kind = 'invoice';

alter table public.workspace_projects enable row level security;
alter table public.workspace_project_entries enable row level security;
alter table public.workspace_project_links enable row level security;

-- Project access and linked-record permissions are checked by the server.
revoke all on public.workspace_projects, public.workspace_project_entries, public.workspace_project_links
  from public, anon, authenticated;
grant select, insert, update, delete on public.workspace_projects, public.workspace_project_entries, public.workspace_project_links
  to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 167, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
