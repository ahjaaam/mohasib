create table public.stock_items (
  catalog_item_id uuid primary key references public.invoice_items_catalog(id) deferrable initially deferred,
  sku text check (sku is null or char_length(trim(sku)) between 1 and 80),
  owner_id uuid not null references auth.users(id) on delete cascade,
  low_stock_threshold numeric(18,3) check (low_stock_threshold between 0 and 999999999),
  quantity numeric(15,3) not null default 0 check (quantity >= 0)
);

create unique index stock_items_owner_sku on public.stock_items (owner_id, lower(sku)) where sku is not null;

create table public.stock_movements (
  id uuid primary key,
  catalog_item_id uuid not null references public.stock_items(catalog_item_id) on delete cascade,
  kind text not null check (kind in ('opening', 'receipt', 'dispatch', 'return', 'count')),
  requested_quantity numeric(18,3) not null,
  delta numeric(18,3) not null,
  quantity_after numeric(15,3) not null check (quantity_after >= 0),
  note text check (char_length(note) <= 500),
  purchase_id uuid references public.receipts(id) on delete set null,
  invoice_id uuid references public.invoices(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  created_by uuid references auth.users(id) on delete set null
);

create index stock_movements_item_date on public.stock_movements (catalog_item_id, created_at desc);
create unique index stock_movements_one_opening on public.stock_movements (catalog_item_id) where kind = 'opening';
create index stock_movements_purchase on public.stock_movements (purchase_id) where purchase_id is not null;
create index stock_movements_invoice on public.stock_movements (invoice_id) where invoice_id is not null;

alter table public.stock_items enable row level security;
alter table public.stock_movements enable row level security;
revoke all on public.stock_items, public.stock_movements from public, anon, authenticated;
grant select, insert, update on public.stock_items to service_role;
grant select, insert on public.stock_movements to service_role;

create function public.record_stock_movement(
  p_id uuid, p_owner_id uuid, p_actor_id uuid, p_catalog_item_id uuid, p_kind text,
  p_quantity numeric, p_expected_quantity numeric, p_note text, p_document_id uuid
) returns void
language plpgsql
set search_path = ''
as $$
declare
  current_quantity numeric;
  change numeric;
  previous public.stock_movements%rowtype;
  purchase_id uuid;
  invoice_id uuid;
begin
  if p_quantity is null or p_quantity < 0 or p_quantity > 999999999
     or p_quantity <> round(p_quantity, 3) or p_kind is null
     or p_kind not in ('opening', 'receipt', 'dispatch', 'return', 'count')
     or (p_quantity = 0 and p_kind not in ('opening', 'count')) then
    raise exception 'stock_invalid_quantity';
  end if;

  select stock.quantity into current_quantity
    from public.stock_items stock
    join public.invoice_items_catalog item on item.id = stock.catalog_item_id
    where stock.catalog_item_id = p_catalog_item_id and stock.owner_id = p_owner_id
      and item.user_id = p_owner_id and item.dossier_id is null
    for update of stock;
  if not found then raise exception 'stock_item_missing'; end if;

  if p_document_id is not null then
    if p_kind = 'receipt' then
      select id into purchase_id from public.receipts
        where id = p_document_id and user_id = p_owner_id and dossier_id is null
          and document_area = 'purchase'
          and ocr_data->>'document_type' = 'invoice' and status = 'matched';
      if not found then raise exception 'stock_document_invalid'; end if;
    elsif p_kind in ('dispatch', 'return') then
      select id into invoice_id from public.invoices
        where id = p_document_id and user_id = p_owner_id and dossier_id is null
          and (status::text in ('sent', 'paid', 'overdue', 'partiellement_payee')
            or (p_kind = 'return' and status::text = 'cancelled'))
          and (invoice_type = 'facture' or (p_kind = 'return' and invoice_type = 'avoir_client'));
      if not found then raise exception 'stock_document_invalid'; end if;
    else
      raise exception 'stock_document_invalid';
    end if;
  end if;

  select * into previous from public.stock_movements where id = p_id;
  if found then
    if previous.catalog_item_id = p_catalog_item_id and previous.created_by = p_actor_id
       and previous.kind = p_kind and previous.requested_quantity = p_quantity
       and previous.note is not distinct from p_note and previous.purchase_id is not distinct from purchase_id
       and previous.invoice_id is not distinct from invoice_id then
      return;
    end if;
    raise exception 'stock_request_conflict';
  end if;

  if p_kind = 'opening' and exists (
    select 1 from public.stock_movements where catalog_item_id = p_catalog_item_id
  ) then
    raise exception 'stock_opening_already_recorded';
  end if;
  if p_kind = 'count' and current_quantity is distinct from p_expected_quantity then
    raise exception 'stock_count_stale';
  end if;

  change := case p_kind
    when 'dispatch' then -p_quantity
    when 'count' then p_quantity - current_quantity
    else p_quantity
  end;
  if current_quantity + change < 0 then raise exception 'stock_insufficient'; end if;

  insert into public.stock_movements (
    id, catalog_item_id, kind, requested_quantity, delta, quantity_after, note, purchase_id, invoice_id, created_by
  ) values (
    p_id, p_catalog_item_id, p_kind, p_quantity, change, current_quantity + change,
    p_note, purchase_id, invoice_id, p_actor_id
  );
  update public.stock_items set quantity = current_quantity + change where catalog_item_id = p_catalog_item_id;
end;
$$;

revoke all on function public.record_stock_movement(uuid, uuid, uuid, uuid, text, numeric, numeric, text, uuid)
  from public, anon, authenticated;
grant execute on function public.record_stock_movement(uuid, uuid, uuid, uuid, text, numeric, numeric, text, uuid)
  to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 144, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
