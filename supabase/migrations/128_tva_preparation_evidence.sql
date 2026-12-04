-- Keep an immutable evidence trail for validated TVA preparations and SIMPL filing.
alter table public.tva_declarations
  add column if not exists calculation_version text,
  add column if not exists calculation_snapshot jsonb,
  add column if not exists source_documents_snapshot jsonb,
  add column if not exists controls_snapshot jsonb,
  add column if not exists validated_by uuid,
  add column if not exists validated_by_email text,
  add column if not exists validated_at timestamptz,
  add column if not exists filed_by uuid,
  add column if not exists filed_by_email text,
  add column if not exists filing_date date;

comment on column public.tva_declarations.calculation_snapshot is
  'Frozen server-side TVA calculation captured when the preparation is validated.';
comment on column public.tva_declarations.source_documents_snapshot is
  'Frozen list of source sales and purchase documents used by the validated preparation.';
comment on column public.tva_declarations.controls_snapshot is
  'Frozen readiness controls captured at validation time.';
comment on column public.tva_declarations.simpl_reference is
  'Reference or receipt identifier entered after filing on SIMPL-TVA.';

alter table public.dossier_tva
  add column if not exists calculation_version text,
  add column if not exists calculation_snapshot jsonb,
  add column if not exists source_documents_snapshot jsonb,
  add column if not exists controls_snapshot jsonb,
  add column if not exists validated_by uuid,
  add column if not exists validated_by_email text,
  add column if not exists validated_at timestamptz,
  add column if not exists filed_by uuid,
  add column if not exists filed_by_email text,
  add column if not exists filing_date date,
  add column if not exists simpl_reference text;
