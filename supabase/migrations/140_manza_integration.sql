create table public.manza_connections (
 id uuid primary key default gen_random_uuid(),scope_key text not null,
 owner_id uuid not null references auth.users(id) on delete cascade,
 company_id uuid not null references public.companies(id) on delete cascade,
 dossier_id uuid references public.dossiers(id) on delete cascade,
 mode text not null check(mode in ('sandbox','live')),api_origin text not null,
 entity_id text not null,entity_name text not null,account_id text not null,account_name text not null,
 credentials_encrypted text,webhook_id text,webhook_secret_encrypted text,
 enabled boolean not null default true,connected_at timestamptz not null default now(),
 lease_token uuid,locked_until timestamptz,notice text,
 unique(mode,entity_id)
);
create unique index manza_active_scope on public.manza_connections(scope_key) where enabled;
create table public.manza_invoice_links (
 id uuid primary key default gen_random_uuid(),connection_id uuid not null references public.manza_connections(id) on delete cascade,
 invoice_id uuid not null references public.invoices(id),invoice_number text not null,
 amount numeric(14,2) not null check(amount>0),reference text not null unique,
 provider_link_id text,url text,
 state text not null check(state in ('creating','unknown','active','clearing','settled','cancelled','expired','failed')),
 paid_at timestamptz,settled_at timestamptz,checked_at timestamptz,provider_updated_at timestamptz,
 recorded_payment_id uuid references public.invoice_payments(id),recorded_at timestamptz,
 created_at timestamptz not null default now(),unique(connection_id,provider_link_id)
);
create unique index manza_one_open_invoice_link on public.manza_invoice_links(invoice_id) where state in ('creating','unknown','active','clearing') or (state='settled' and recorded_payment_id is null);
create index manza_links_connection on public.manza_invoice_links(connection_id,created_at desc);
create table public.manza_webhook_events (
 connection_id uuid not null references public.manza_connections(id) on delete cascade,event_id text not null,
 provider_link_id text not null,reference text,body_hash text not null,completed_at timestamptz,last_attempt_at timestamptz,
 created_at timestamptz not null default now(),primary key(connection_id,event_id)
);
create index manza_pending_events on public.manza_webhook_events(last_attempt_at) where completed_at is null;
alter table public.manza_connections enable row level security;
alter table public.manza_invoice_links enable row level security;
alter table public.manza_webhook_events enable row level security;
revoke all on public.manza_connections,public.manza_invoice_links,public.manza_webhook_events from public,anon,authenticated;
grant all on public.manza_connections,public.manza_invoice_links,public.manza_webhook_events to service_role;

-- Refreshes and disconnects cannot race a receipt into another account.
create function public.manza_update_link(p_link uuid,p_lease uuid,p_data jsonb)
returns void language plpgsql set search_path=public as $$
declare l public.manza_invoice_links%rowtype;c public.manza_connections%rowtype;
begin
 select connection_id into l.connection_id from public.manza_invoice_links where id=p_link;
 select * into c from public.manza_connections where id=l.connection_id for update;
 if not found or not c.enabled or p_lease is null or c.lease_token is distinct from p_lease or c.locked_until is null or c.locked_until<now() then raise exception 'manza_connection_changed';end if;
 select * into l from public.manza_invoice_links where id=p_link for update;
 if l.provider_link_id is not null and l.provider_link_id<>p_data->>'provider_link_id' then raise exception 'manza_link_mismatch';end if;
 -- Never let stale provider data undo observed acceptance/settlement.
 if l.paid_at is not null and (p_data->>'paid_at') is null then raise exception 'manza_state_regression';end if;
 if l.settled_at is not null and (p_data->>'settled_at') is null then raise exception 'manza_state_regression';end if;
 if l.provider_updated_at is not null and (p_data->>'provider_updated_at')::timestamptz<l.provider_updated_at then return;end if;
 update public.manza_invoice_links set provider_link_id=p_data->>'provider_link_id',url=p_data->>'url',state=p_data->>'state',
 paid_at=(p_data->>'paid_at')::timestamptz,settled_at=(p_data->>'settled_at')::timestamptz,
 provider_updated_at=(p_data->>'provider_updated_at')::timestamptz,checked_at=now() where id=p_link;
end; $$;

-- Explicit confirmation only; provider callbacks never record a financial payment.
create function public.confirm_manza_invoice_payment(p_link uuid,p_actor uuid,p_owner uuid,p_company uuid,p_dossier uuid)
returns jsonb language plpgsql set search_path=public as $$
declare l public.manza_invoice_links%rowtype;c public.manza_connections%rowtype;inv public.invoices%rowtype;
 paid numeric;credited numeric;remaining_value numeric;recorded jsonb;payment_day date;today_value date:=(now() at time zone 'Africa/Casablanca')::date;
begin
 select * into c from public.manza_connections where id=(select connection_id from public.manza_invoice_links where id=p_link) for share;
 if not found or c.owner_id<>p_owner or c.company_id<>p_company or c.dossier_id is distinct from p_dossier then raise exception 'manza_scope_invalid';end if;
 select * into l from public.manza_invoice_links where id=p_link for update;
 if l.recorded_payment_id is not null then return jsonb_build_object('payment_id',l.recorded_payment_id,'amount',l.amount,'already_recorded',true);end if;
 if not c.enabled or c.mode<>'live' or l.state<>'settled' or l.paid_at is null or l.settled_at is null or l.checked_at is null or l.checked_at<now()-interval '5 minutes' then raise exception 'manza_settlement_required';end if;
 if not exists(select 1 from public.companies where id=p_company and user_id=p_owner) then raise exception 'manza_scope_invalid';end if;
 select * into inv from public.invoices where id=l.invoice_id and user_id=p_owner and dossier_id is not distinct from p_dossier for update;
 if not found or inv.invoice_type<>'facture' or inv.status::text not in ('sent','paid','overdue','partiellement_payee') or upper(coalesce(inv.currency,'MAD'))<>'MAD' then raise exception 'manza_invoice_invalid';end if;
 payment_day:=(l.paid_at at time zone 'Africa/Casablanca')::date;
 if payment_day>today_value or payment_day<inv.issue_date then raise exception 'manza_payment_date_invalid';end if;
 perform 1 from public.accounting_periods where mois=extract(month from payment_day) and annee=extract(year from payment_day)
 and ((p_dossier is null and company_id=p_company and dossier_id is null) or dossier_id=p_dossier) for share;
 if exists(select 1 from public.accounting_periods where mois=extract(month from payment_day) and annee=extract(year from payment_day) and is_locked
 and ((p_dossier is null and company_id=p_company and dossier_id is null) or dossier_id=p_dossier)) then raise exception 'manza_period_locked';end if;
 if exists(select 1 from public.invoice_payments where invoice_id=inv.id and allocation_status='confirmed' and payment_type='encaissement'
 and (date_paiement>today_value or montant<=0 or dossier_id is distinct from p_dossier or (p_dossier is null and company_id is distinct from p_company))) then raise exception 'manza_evidence_invalid';end if;
 select coalesce(sum(montant),0) into paid from public.invoice_payments where invoice_id=inv.id and allocation_status='confirmed' and payment_type='encaissement';
 if exists(select 1 from public.invoices where linked_invoice_id=inv.id and invoice_type='avoir_client' and status::text in ('sent','paid','overdue','partiellement_payee')
 and user_id=p_owner and dossier_id is not distinct from p_dossier and issue_date<=today_value and (upper(coalesce(currency,'MAD'))<>'MAD' or total<0 or client_id is distinct from inv.client_id)) then raise exception 'manza_credit_invalid';end if;
 select coalesce(sum(round(total,2)),0) into credited from public.invoices where linked_invoice_id=inv.id and invoice_type='avoir_client'
 and status::text in ('sent','paid','overdue','partiellement_payee') and user_id=p_owner and dossier_id is not distinct from p_dossier and client_id is not distinct from inv.client_id and issue_date<=today_value;
 remaining_value:=greatest(0,round(inv.total,2)-paid-credited);
 if l.amount<>remaining_value then raise exception 'manza_balance_changed';end if;
 recorded:=public.record_invoice_payment(inv.id,l.amount,payment_day,'Carte bancaire',l.reference,'Règlement client brut via Manza. Frais et rapprochement bancaire à traiter séparément.');
 update public.invoice_payments set request_id=l.id,confirmed_by=p_actor,match_method='manza_confirmed_settlement',
 match_evidence=jsonb_build_object('source','manza','provider_link_id',l.provider_link_id,'connection_id',c.id,'paid_at',l.paid_at,'settled_at',l.settled_at)
 where id=(recorded->'payment'->>'id')::uuid;
 update public.invoices set reste_a_payer=0,status='paid'::public.invoice_status where id=inv.id;
 update public.manza_invoice_links set recorded_payment_id=(recorded->'payment'->>'id')::uuid,recorded_at=now() where id=l.id;
 return jsonb_build_object('payment_id',recorded->'payment'->>'id','amount',l.amount,'already_recorded',false);
end; $$;
revoke all on function public.manza_update_link(uuid,uuid,jsonb) from public,anon,authenticated;
revoke all on function public.confirm_manza_invoice_payment(uuid,uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.manza_update_link(uuid,uuid,jsonb) to service_role;
grant execute on function public.confirm_manza_invoice_payment(uuid,uuid,uuid,uuid,uuid) to service_role;
insert into public.app_schema_version(singleton,version,applied_at) values(true,140,now()) on conflict(singleton) do update set version=excluded.version,applied_at=excluded.applied_at;
notify pgrst,'reload schema';
