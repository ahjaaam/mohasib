-- Operational review is independent of accounting approval and VAT eligibility.
alter table public.transactions
  add column if not exists invoice_not_required boolean not null default false;

comment on column public.transactions.invoice_not_required is
  'User verified a bank fee or internal transfer without an invoice; does not approve accounting or VAT.';

-- A change to the reviewed facts requires verification again, from any writer.
create or replace function public.reset_transaction_invoice_requirement()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.category is distinct from old.category
    or new.type is distinct from old.type
    or new.amount is distinct from old.amount
    or new.date is distinct from old.date
    or new.description is distinct from old.description then
    new.invoice_not_required := false;
  end if;
  return new;
end;
$$;

drop trigger if exists reset_transaction_invoice_requirement on public.transactions;
create trigger reset_transaction_invoice_requirement
before update of category, type, amount, date, description on public.transactions
for each row execute function public.reset_transaction_invoice_requirement();

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 132, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
