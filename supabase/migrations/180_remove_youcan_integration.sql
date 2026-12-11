-- Remove provider-only connection data, imported orders and webhook receipts.
drop function if exists public.youcan_save_orders(uuid, uuid, jsonb, integer, boolean);
drop function if exists public.youcan_sales_summary(uuid, date, date);
drop function if exists public.youcan_order_page(uuid, date, date, text, text, integer);

drop table if exists public.youcan_webhook_receipts;
drop table if exists public.youcan_orders;
drop table if exists public.youcan_connections;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 180, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at
where public.app_schema_version.version <= excluded.version;
notify pgrst, 'reload schema';
