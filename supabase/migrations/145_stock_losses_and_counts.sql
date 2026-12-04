alter table public.stock_movements
  drop constraint stock_movements_kind_check,
  add constraint stock_movements_kind_check
    check (kind in ('opening', 'receipt', 'dispatch', 'return', 'count', 'loss')),
  add constraint stock_movements_loss_reason_check
    check (kind <> 'loss' or nullif(trim(note), '') is not null);

create table public.stock_count_sessions (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  lines jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.stock_count_sessions enable row level security;
revoke all on public.stock_count_sessions from public, anon, authenticated;
grant select, insert on public.stock_count_sessions to service_role;

alter table public.stock_movements
  add column count_session_id uuid references public.stock_count_sessions(id) on delete cascade;
grant update (count_session_id) on public.stock_movements to service_role;

create or replace function public.record_stock_movement(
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
  if p_quantity is null or p_quantity < 0 or p_quantity > (case when p_kind = 'count' then 999999999999.999 else 999999999 end)
     or p_quantity <> round(p_quantity, 3) or p_kind is null
     or p_kind not in ('opening', 'receipt', 'dispatch', 'return', 'count', 'loss')
     or (p_quantity = 0 and p_kind not in ('opening', 'count')) then
    raise exception 'stock_invalid_quantity';
  end if;

  if p_kind = 'loss' and nullif(trim(p_note), '') is null then
    raise exception 'stock_loss_reason_required';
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
    when 'loss' then -p_quantity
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

create function public.record_stock_count(
  p_id uuid, p_owner_id uuid, p_actor_id uuid, p_lines jsonb
) returns void
language plpgsql
set search_path = ''
as $$
declare
  snapshot jsonb;
  existing public.stock_count_sessions%rowtype;
  line record;
  movement_id uuid;
begin
  if jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'stock_count_invalid';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 200 then
    raise exception 'stock_count_invalid';
  end if;

  select jsonb_agg(value order by value->>'itemId') into snapshot
    from jsonb_array_elements(p_lines);
  if (select count(distinct value->>'itemId') from jsonb_array_elements(snapshot))
      <> jsonb_array_length(snapshot) then
    raise exception 'stock_count_invalid';
  end if;

  insert into public.stock_count_sessions (id, owner_id, created_by, lines)
    values (p_id, p_owner_id, p_actor_id, snapshot)
    on conflict (id) do nothing;
  if not found then
    select * into existing from public.stock_count_sessions where id = p_id;
    if existing.owner_id = p_owner_id and existing.created_by = p_actor_id and existing.lines = snapshot then
      return;
    end if;
    raise exception 'stock_request_conflict';
  end if;

  -- Acquire stock row locks in item order across concurrent counts.
  for line in
    select * from jsonb_to_recordset(snapshot)
      as entries("itemId" uuid, quantity numeric, "expectedQuantity" numeric)
      order by "itemId"
  loop
    movement_id := gen_random_uuid();
    perform public.record_stock_movement(
      movement_id, p_owner_id, p_actor_id, line."itemId", 'count',
      line.quantity, line."expectedQuantity", null, null
    );
    update public.stock_movements set count_session_id = p_id where id = movement_id;
  end loop;
end;
$$;

revoke all on function public.record_stock_count(uuid, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.record_stock_count(uuid, uuid, uuid, jsonb) to service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 145, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
