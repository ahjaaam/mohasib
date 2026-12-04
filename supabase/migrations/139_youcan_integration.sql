-- Provider records are separate from Mohasib invoices, accounting and receipts.
create table public.youcan_connections (
  id uuid primary key default gen_random_uuid(),
  scope_key text not null,
  owner_id uuid not null references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  dossier_id uuid references public.dossiers(id) on delete cascade,
  provider_store_id text not null unique,
  store_name text not null,
  token_encrypted text,
  enabled boolean not null default true,
  connected_at timestamptz not null default now(),
  last_sync_at timestamptz,
  last_attempt_at timestamptz,
  history_complete boolean not null default false,
  sync_page integer not null default 1 check(sync_page >= 1),
  webhook_ready boolean not null default false,
  notice text,
  lease_token uuid,
  locked_until timestamptz
);
create unique index youcan_active_scope on public.youcan_connections(scope_key) where enabled;
create table public.youcan_orders (
  connection_id uuid not null references public.youcan_connections(id) on delete cascade,
  provider_order_id text not null,
  reference text not null,
  currency text not null check(currency ~ '^[A-Z]{3}$'),
  total numeric(20,6) not null check(total >= 0),
  vat numeric(20,6),
  order_status text not null, payment_status text not null, shipping_status text not null,
  payment_method text, refunded_by_platform boolean not null default false,
  customer_id text, customer_name text, customer_email text, customer_phone text,
  shipping_amount numeric(20,6), discount jsonb, coupon_code text, items jsonb not null,
  ordered_at timestamptz not null, provider_updated_at timestamptz not null,
  imported_at timestamptz not null default now(),
  primary key(connection_id,provider_order_id)
);
create index youcan_orders_date on public.youcan_orders(connection_id, ordered_at desc);
create table public.youcan_webhook_receipts (
  connection_id uuid not null references public.youcan_connections(id) on delete cascade,
  event_hash text not null, provider_order_id text not null, event_happened_at timestamptz not null,
  completed_at timestamptz, last_attempt_at timestamptz, created_at timestamptz not null default now(),
  primary key(connection_id,event_hash)
);
create index youcan_pending_webhooks on public.youcan_webhook_receipts(last_attempt_at) where completed_at is null;
alter table public.youcan_connections enable row level security;
alter table public.youcan_orders enable row level security;
alter table public.youcan_webhook_receipts enable row level security;
revoke all on public.youcan_connections, public.youcan_orders, public.youcan_webhook_receipts from public,anon,authenticated;
grant all on public.youcan_connections, public.youcan_orders, public.youcan_webhook_receipts to service_role;

-- One page and its cursor commit together. A disconnected/replaced lease cannot write.
create function public.youcan_save_orders(p_connection uuid,p_lease uuid,p_orders jsonb,p_next_page integer default null,p_finish boolean default false)
returns void language plpgsql set search_path = public as $$
declare c public.youcan_connections%rowtype;
begin
 select * into c from public.youcan_connections where id=p_connection for update;
 if not found or not c.enabled or p_lease is null or c.lease_token is distinct from p_lease or c.locked_until is null or c.locked_until < now() then raise exception 'youcan_connection_changed'; end if;
 if jsonb_typeof(p_orders) <> 'array' or jsonb_array_length(p_orders)>100 then raise exception 'youcan_page_invalid'; end if;
 insert into public.youcan_orders(connection_id,provider_order_id,reference,currency,total,vat,order_status,payment_status,shipping_status,payment_method,refunded_by_platform,customer_id,customer_name,customer_email,customer_phone,shipping_amount,discount,coupon_code,items,ordered_at,provider_updated_at)
 select p_connection,x.provider_order_id,x.reference,x.currency,x.total,x.vat,x.order_status,x.payment_status,x.shipping_status,x.payment_method,x.refunded_by_platform,x.customer_id,x.customer_name,x.customer_email,x.customer_phone,x.shipping_amount,x.discount,x.coupon_code,x.items,x.ordered_at,x.provider_updated_at
 from jsonb_to_recordset(p_orders) as x(provider_order_id text,reference text,currency text,total numeric,vat numeric,order_status text,payment_status text,shipping_status text,payment_method text,refunded_by_platform boolean,customer_id text,customer_name text,customer_email text,customer_phone text,shipping_amount numeric,discount jsonb,coupon_code text,items jsonb,ordered_at timestamptz,provider_updated_at timestamptz)
 on conflict(connection_id,provider_order_id) do update set
 reference=excluded.reference,currency=excluded.currency,total=excluded.total,vat=excluded.vat,order_status=excluded.order_status,payment_status=excluded.payment_status,shipping_status=excluded.shipping_status,payment_method=excluded.payment_method,refunded_by_platform=excluded.refunded_by_platform,customer_id=excluded.customer_id,customer_name=excluded.customer_name,customer_email=excluded.customer_email,customer_phone=excluded.customer_phone,shipping_amount=excluded.shipping_amount,discount=excluded.discount,coupon_code=excluded.coupon_code,items=excluded.items,ordered_at=excluded.ordered_at,provider_updated_at=excluded.provider_updated_at,imported_at=now()
 where public.youcan_orders.provider_updated_at <= excluded.provider_updated_at;
 update public.youcan_connections set sync_page=case when p_finish then 1 else coalesce(p_next_page,sync_page) end,
 history_complete=history_complete or p_finish,last_sync_at=case when p_finish then now() else last_sync_at end,notice=null
 where id=p_connection;
end; $$;
create function public.youcan_sales_summary(p_connection uuid,p_from date,p_to date)
returns jsonb language sql stable set search_path = public as $$
select coalesce(jsonb_agg(t order by currency),'[]'::jsonb) from (
 select currency,count(*) orders,
 count(*) filter(where order_status in ('cancelled','canceled')) cancelled_orders,
 coalesce(sum(total) filter(where order_status not in ('cancelled','canceled')),0) ordered_total,
 count(*) filter(where payment_status='paid' and order_status not in ('cancelled','canceled')) marked_paid_orders,
 coalesce(sum(total) filter(where payment_status='paid' and order_status not in ('cancelled','canceled')),0) marked_paid_order_total,
 count(*) filter(where payment_status='unknown') unknown_payment_orders,
 count(*) filter(where refunded_by_platform) platform_refunded_orders
 from public.youcan_orders where connection_id=p_connection and (p_from is null or (ordered_at at time zone 'Africa/Casablanca')::date >= p_from) and (ordered_at at time zone 'Africa/Casablanca')::date <= p_to group by currency
) t;
$$;
create function public.youcan_order_page(p_connection uuid,p_from date,p_to date,p_query text default '',p_payment text default '',p_offset integer default 0)
returns jsonb language sql stable set search_path = public as $$
with selected as (
 select * from public.youcan_orders where connection_id=p_connection
 and (p_from is null or (ordered_at at time zone 'Africa/Casablanca')::date >= p_from)
 and (ordered_at at time zone 'Africa/Casablanca')::date <= p_to
 and (p_payment='' or payment_status=p_payment)
 and (p_query='' or provider_order_id=p_query or strpos(lower(reference || ' ' || coalesce(customer_name,'') || ' ' || coalesce(customer_email,'') || ' ' || coalesce(customer_phone,'')),lower(p_query))>0)
), page as (select * from selected order by ordered_at desc,provider_order_id limit 20 offset greatest(0,least(p_offset,1000000)))
select jsonb_build_object('orders',coalesce((select jsonb_agg(to_jsonb(page)-'connection_id' order by ordered_at desc,provider_order_id) from page),'[]'::jsonb),
 'matching_count',(select count(*) from selected),'offset',p_offset,'next_offset',case when (select count(*) from selected)>p_offset+20 then p_offset+20 else null end);
$$;
revoke all on function public.youcan_order_page(uuid,date,date,text,text,integer) from public,anon,authenticated;
grant execute on function public.youcan_order_page(uuid,date,date,text,text,integer) to service_role;
revoke all on function public.youcan_save_orders(uuid,uuid,jsonb,integer,boolean) from public,anon,authenticated;
revoke all on function public.youcan_sales_summary(uuid,date,date) from public,anon,authenticated;
grant execute on function public.youcan_save_orders(uuid,uuid,jsonb,integer,boolean) to service_role;
grant execute on function public.youcan_sales_summary(uuid,date,date) to service_role;
insert into public.app_schema_version(singleton,version,applied_at) values(true,139,now()) on conflict(singleton) do update set version=excluded.version,applied_at=excluded.applied_at;
notify pgrst,'reload schema';
