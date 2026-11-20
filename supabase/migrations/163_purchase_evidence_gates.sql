-- Rollback after disconnecting the new approval client:
-- drop trigger if exists numbers_trust_purchase_gate on public.receipts;
-- drop function if exists public.guard_numbers_trust_purchase();
-- drop index if exists public.receipts_purchase_evidence_sha256;
-- drop function if exists public.attest_purchase_file(uuid,text,text);
-- Keep public.purchase_file_attestations as supporting audit evidence.
-- No backfill. Run scripts/numbers-trust-preflight.sql first. Historical approvals retain their evidence.
create index if not exists receipts_purchase_evidence_sha256
on public.receipts (user_id,dossier_id,((ocr_data->>'evidence_sha256')))
where status='matched' and ocr_data->>'evidence_sha256' is not null;

create table if not exists public.purchase_file_attestations (
  receipt_id uuid primary key references public.receipts(id) on delete cascade,
  storage_path text not null,
  sha256 text not null check(sha256 ~ '^[a-f0-9]{64}$'),
  checked_at timestamptz not null default now()
);
alter table public.purchase_file_attestations enable row level security;
revoke all on public.purchase_file_attestations from public, anon, authenticated;

create or replace function public.attest_purchase_file(p_receipt uuid,p_path text,p_sha256 text)
returns void language plpgsql security definer set search_path=public as $$
begin
  if auth.role() is distinct from 'service_role' or p_sha256 is null or p_sha256 !~ '^[a-f0-9]{64}$' then
    raise exception 'purchase_approval_hash_forbidden';
  end if;
  perform 1 from public.receipts r
    where r.id=p_receipt and r.storage_path=p_path and r.status::text='pending' for update;
  if not found then raise exception 'purchase_approval_file_changed'; end if;
  insert into public.purchase_file_attestations(receipt_id,storage_path,sha256)
  values(p_receipt,p_path,p_sha256) on conflict(receipt_id) do update
    set storage_path=excluded.storage_path,sha256=excluded.sha256,checked_at=statement_timestamp();
end;
$$;
revoke all on function public.attest_purchase_file(uuid,text,text) from public,anon,authenticated;
grant execute on function public.attest_purchase_file(uuid,text,text) to service_role;

create or replace function public.guard_numbers_trust_purchase()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  fingerprint text := new.ocr_data->>'evidence_sha256';
  vendor text := lower(regexp_replace(coalesce(new.ocr_data->>'vendor_name',new.ocr_data->>'vendor',''),'[^[:alnum:]]','','g'));
  reference text := lower(regexp_replace(coalesce(new.ocr_data->>'receipt_number',new.ocr_data->>'invoice_number',''),'[^[:alnum:]]','','g'));
  amount numeric;
  issue_on date;
  today date := (statement_timestamp() at time zone 'Africa/Casablanca')::date;
  original_date date;
  raw_difference numeric;
  reason text := btrim(new.ocr_data->>'evidence_override_reason');
  scope_key text := new.user_id::text || ':' || coalesce(new.dossier_id::text,'business');
  booking_link boolean;
  financial_keys text[] := array['document_type','is_supplier_invoice','date','due_date','amount','amount_ht','amount_ttc',
    'tva_rate','tva_amount','discount_amount','commercial_discount_amount','settlement_discount_amount','currency',
    'vendor','vendor_name','receipt_number','invoice_number','compte','evidence_sha256','evidence_override_reason',
    'evidence_override_actor','evidence_override_at'];
begin
  if tg_op = 'INSERT' then
    if new.status::text='matched' and new.document_area='purchase'
      and new.ocr_data->>'document_type' in ('invoice','receipt')
      and new.ocr_data->>'is_supplier_invoice' is distinct from 'false'
    then raise exception 'purchase_booking_evidence_required'; end if;
    return new;
  end if;
  if old.status::text<>'matched' and (new.status::text<>'matched'
    or new.ocr_data->>'document_type' not in ('invoice','receipt')
    or new.ocr_data->>'is_supplier_invoice'='false') then return new; end if;
  -- Supporting documents can be acknowledged without posting. Protect the financial approval path.
  select exists(select 1 from public.accounting_booking_batches b
    where b.source_id=new.id and b.source_type='purchase'
      and b.dossier_id is not distinct from old.dossier_id
      and (old.dossier_id is not null or exists (
        select 1 from public.companies c where c.id=b.company_id and c.user_id=old.user_id
      ))) into booking_link;
  if old.status::text='matched' then
    if booking_link and (new.status is distinct from old.status
        or new.storage_path is distinct from old.storage_path
        or new.user_id is distinct from old.user_id or new.dossier_id is distinct from old.dossier_id
        or exists(select 1 from unnest(financial_keys) key where new.ocr_data->key is distinct from old.ocr_data->key))
    then raise exception 'approved_purchase_requires_credit_note'; end if;
    return new;
  end if;
  if not booking_link then
    if new.document_area='purchase' then raise exception 'purchase_booking_evidence_required'; end if;
    return new;
  end if;

  begin
    issue_on := (new.ocr_data->>'date')::date;
    amount := (new.ocr_data->>'amount_ttc')::numeric;
    if issue_on is null or issue_on < date '2000-01-01' or issue_on > today
      or new.ocr_data->>'date' <> to_char(issue_on,'YYYY-MM-DD') then raise exception 'purchase_approval_date_invalid'; end if;
    if amount is null or amount <= 0 or (new.ocr_data->>'amount_ht') is null or (new.ocr_data->>'tva_amount') is null
      or round(amount,2)<>amount
      or (new.ocr_data->>'amount_ht')::numeric+(new.ocr_data->>'tva_amount')::numeric
        -coalesce((new.ocr_data->>'discount_amount')::numeric,0)<>amount then raise exception 'purchase_approval_totals_invalid'; end if;
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'purchase_approval_evidence_invalid';
  end;
  begin
    original_date := (old.ocr_data->>'date')::date;
    raw_difference := abs((old.ocr_data->>'amount_ht')::numeric+(old.ocr_data->>'tva_amount')::numeric
      -coalesce((old.ocr_data->>'discount_amount')::numeric,0)-coalesce(old.ocr_data->>'amount_ttc',old.ocr_data->>'amount')::numeric);
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raw_difference := null;
  end;
  if raw_difference is distinct from 0 or original_date is null
    or old.ocr_data->>'date' is distinct from to_char(original_date,'YYYY-MM-DD') or original_date < date '2000-01-01' or original_date > today then
    if reason is null or length(reason) not between 5 and 500 or auth.uid() is null then raise exception 'purchase_approval_reason_required'; end if;
    new.ocr_data := new.ocr_data || jsonb_build_object('evidence_override_reason',reason,
      'evidence_override_actor',auth.uid(),'evidence_override_at',statement_timestamp());
  else
    new.ocr_data := new.ocr_data - array['evidence_override_reason','evidence_override_actor','evidence_override_at'];
  end if;

  if new.storage_path is not null and not exists (
    select 1 from public.purchase_file_attestations a
    where a.receipt_id=new.id and a.storage_path=new.storage_path and a.sha256=fingerprint
  ) then raise exception 'purchase_approval_hash_required'; end if;
  if new.storage_path is null and fingerprint is not null then raise exception 'purchase_approval_hash_required'; end if;
  if fingerprint is not null then
    perform pg_advisory_xact_lock(hashtextextended(scope_key || ':hash:' || fingerprint,163));
    if exists(select 1 from public.receipts r where r.id<>new.id and r.user_id=new.user_id
      and r.dossier_id is not distinct from new.dossier_id and r.status='matched' and r.ocr_data->>'evidence_sha256'=fingerprint)
    then raise exception 'purchase_duplicate_file'; end if;
  end if;
  if vendor<>'' and reference<>'' then
    perform pg_advisory_xact_lock(hashtextextended(scope_key || ':supplier:' || vendor || ':' || reference,163));
    if exists(select 1 from public.receipts r where r.id<>new.id and r.user_id=new.user_id
      and r.dossier_id is not distinct from new.dossier_id and r.status='matched'
      and lower(regexp_replace(coalesce(r.ocr_data->>'vendor_name',r.ocr_data->>'vendor',''),'[^[:alnum:]]','','g'))=vendor
      and lower(regexp_replace(coalesce(r.ocr_data->>'receipt_number',r.ocr_data->>'invoice_number',''),'[^[:alnum:]]','','g'))=reference
      and case when coalesce(r.ocr_data->>'amount_ttc',r.ocr_data->>'amount','')~'^[0-9]+(\.[0-9]+)?$'
        then coalesce(r.ocr_data->>'amount_ttc',r.ocr_data->>'amount')::numeric=amount else false end)
    then raise exception 'purchase_duplicate_reference_amount'; end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_numbers_trust_purchase() from public, anon, authenticated;
drop trigger if exists numbers_trust_purchase_gate on public.receipts;
create trigger numbers_trust_purchase_gate before insert or update of status,ocr_data,storage_path,user_id,dossier_id on public.receipts
for each row execute function public.guard_numbers_trust_purchase();

insert into public.app_schema_version(singleton, version, applied_at)
values (true,163,now()) on conflict (singleton) do update set version=greatest(public.app_schema_version.version,excluded.version),applied_at=now();
notify pgrst,'reload schema';
