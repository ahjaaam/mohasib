-- Operational metadata only: never store prompts, email bodies or tool arguments.
create table public.ai_chat_calls (
  id uuid primary key,
  request_id uuid not null,
  company_id uuid not null references public.companies(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  conversation_id uuid references public.chat_conversations(id) on delete set null,
  dossier_id uuid references public.dossiers(id) on delete set null,
  call_index integer not null check (call_index >= 0),
  model text not null,
  provider_message_id text,
  started_at timestamptz not null default now(), finished_at timestamptz,
  duration_ms bigint check (duration_ms >= 0),
  status text not null check (status in ('running','completed','failed')),
  usage_status text not null check (usage_status in ('missing','partial','complete')),
  stop_reason text,
  input_tokens bigint not null default 0 check (input_tokens >= 0),
  output_tokens bigint not null default 0 check (output_tokens >= 0),
  cache_read_input_tokens bigint not null default 0 check (cache_read_input_tokens >= 0),
  cache_creation_input_tokens bigint not null default 0 check (cache_creation_input_tokens >= 0),
  cache_creation_1h_tokens bigint not null default 0 check (cache_creation_1h_tokens >= 0),
  estimated_cost_usd numeric(20,10) check (estimated_cost_usd >= 0),
  pricing jsonb,
  unique(request_id, call_index)
);
create index ai_chat_calls_company_time on public.ai_chat_calls(company_id, started_at desc);
create index ai_chat_calls_time on public.ai_chat_calls(started_at desc);
create table public.ai_chat_tool_events (
  id uuid primary key,
  request_id uuid not null,
  company_id uuid not null references public.companies(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  conversation_id uuid references public.chat_conversations(id) on delete set null,
  dossier_id uuid references public.dossiers(id) on delete set null,
  action_id uuid references public.chat_workflow_actions(id) on delete set null,
  started_at timestamptz not null default now(),
  tool text not null,
  state text not null check (state in ('completed','needs_input','failed')),
  duration_ms bigint not null check (duration_ms >= 0)
);
create index ai_chat_tools_time on public.ai_chat_tool_events(company_id, started_at desc);
create index ai_chat_tools_request on public.ai_chat_tool_events(request_id);
alter table public.ai_chat_calls enable row level security;
alter table public.ai_chat_tool_events enable row level security;
revoke all on public.ai_chat_calls, public.ai_chat_tool_events from public, anon, authenticated;
grant all on public.ai_chat_calls, public.ai_chat_tool_events to service_role;

-- Aggregate in SQL so dashboards are never silently capped by the REST row limit.
create function public.ai_chat_measurement_report(p_from timestamptz default null, p_to timestamptz default null, p_company uuid default null, p_offset integer default 0)
returns jsonb language sql stable set search_path = public as $$
with calls as (
  select * from public.ai_chat_calls where (p_from is null or started_at >= p_from) and (p_to is null or started_at <= p_to) and (p_company is null or company_id = p_company)
), requests as (
  select request_id, company_id, min(started_at) started_at, count(*) calls,
    sum(input_tokens) input_tokens, sum(output_tokens) output_tokens,
    sum(cache_read_input_tokens) cache_read_input_tokens, sum(cache_creation_input_tokens) cache_creation_input_tokens,
    sum(estimated_cost_usd) cost, bool_and(usage_status = 'complete' and estimated_cost_usd is not null) complete,
    bool_or(status = 'failed') failed, bool_or(status = 'running') running
  from calls group by request_id, company_id
), companies as (
  select r.company_id, c.raison_sociale company_name, count(*) requests, sum(r.calls) calls, sum(r.cost) cost,
    count(*) filter(where r.complete) complete_requests,
    avg(r.cost) filter(where r.complete) average_cost,
    percentile_cont(0.95) within group(order by r.cost) filter(where r.complete) p95_cost,
    count(*) filter(where r.failed) failures
  from requests r left join public.companies c on c.id = r.company_id group by r.company_id, c.raison_sociale
), tools as (
  select t.tool, count(*) executions, count(*) filter(where t.state = 'failed') failures,
    count(*) filter(where t.state = 'needs_input') clarifications, round(avg(t.duration_ms)) average_ms,
    count(distinct t.action_id) filter(where a.status = 'completed') completed_workflows
  from public.ai_chat_tool_events t left join public.chat_workflow_actions a on a.id = t.action_id
  where (p_from is null or t.started_at >= p_from) and (p_to is null or t.started_at <= p_to) and (p_company is null or t.company_id = p_company)
  group by t.tool
), recent as (
  select r.*, c.raison_sociale company_name,
    (select jsonb_agg(jsonb_build_object('id', x.id, 'model', x.model, 'status', x.status, 'usage_status', x.usage_status, 'input_tokens', x.input_tokens, 'output_tokens', x.output_tokens,
      'cache_read_input_tokens', x.cache_read_input_tokens, 'cache_creation_input_tokens', x.cache_creation_input_tokens,
      'estimated_cost_usd', x.estimated_cost_usd, 'duration_ms', x.duration_ms, 'stop_reason', x.stop_reason, 'pricing', x.pricing) order by x.call_index) from calls x where x.request_id = r.request_id) model_calls
  from requests r left join public.companies c on c.id = r.company_id order by r.started_at desc, r.request_id limit 30 offset greatest(0, least(p_offset, 1000000))
)
select jsonb_build_object(
  'totals', (select jsonb_build_object('requests', count(*), 'calls', coalesce(sum(calls),0), 'cost', sum(cost), 'incomplete_requests', count(*) filter(where not complete),
    'average_cost', avg(cost) filter(where complete), 'p95_cost', percentile_cont(0.95) within group(order by cost) filter(where complete), 'failures', count(*) filter(where failed)) from requests),
  'companies', coalesce((select jsonb_agg(companies order by cost desc nulls last) from companies), '[]'::jsonb),
  'tools', coalesce((select jsonb_agg(tools order by failures desc, executions desc) from tools), '[]'::jsonb),
  'recent', coalesce((select jsonb_agg(recent order by started_at desc, request_id) from recent), '[]'::jsonb)
);
$$;
revoke all on function public.ai_chat_measurement_report(timestamptz,timestamptz,uuid,integer) from public, anon, authenticated;
grant execute on function public.ai_chat_measurement_report(timestamptz,timestamptz,uuid,integer) to service_role;
insert into public.app_schema_version(singleton,version,applied_at) values (true,136,now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
