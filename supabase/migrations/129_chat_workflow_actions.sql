-- Server-owned review snapshots. Browsers can neither mint nor approve actions via SQL.
CREATE TABLE public.chat_workflow_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  dossier_id uuid REFERENCES public.dossiers(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('invoice_draft', 'payment_reminder', 'invoice_email')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'cancelled')),
  payload jsonb NOT NULL,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '1 hour'
);
CREATE INDEX chat_workflow_actions_conversation ON public.chat_workflow_actions(conversation_id, created_at);
ALTER TABLE public.chat_workflow_actions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.chat_workflow_actions FROM anon, authenticated;
GRANT ALL ON public.chat_workflow_actions TO service_role;
COMMENT ON TABLE public.chat_workflow_actions IS 'Reviewed chat actions; scoped and authorized by server routes. Stable IDs are invoice and email idempotency keys.';

-- Commit the receipt and email/reminder counters together, once only.
CREATE FUNCTION public.complete_chat_workflow_action(p_action_id uuid, p_actor_id uuid, p_result jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $$
DECLARE a public.chat_workflow_actions%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.chat_workflow_actions WHERE id = p_action_id AND actor_id = p_actor_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'workflow_not_found'; END IF;
  IF a.status = 'completed' THEN RETURN to_jsonb(a); END IF;
  IF a.status <> 'processing' THEN RAISE EXCEPTION 'workflow_not_processing'; END IF;
  UPDATE public.chat_workflow_actions SET status = 'completed', result = p_result, updated_at = now()
    WHERE id = a.id RETURNING * INTO a;
  IF a.kind IN ('payment_reminder', 'invoice_email') THEN
    UPDATE public.invoices SET
      relance_count = CASE WHEN a.kind = 'payment_reminder' THEN coalesce(relance_count, 0) + 1 ELSE relance_count END,
      last_relance_at = CASE WHEN a.kind = 'payment_reminder' THEN now() ELSE last_relance_at END,
      email_sent_count = coalesce(email_sent_count, 0) + 1,
      email_sent_at = now()
    WHERE user_id = a.owner_id AND dossier_id IS NOT DISTINCT FROM a.dossier_id
      AND id IN (SELECT (value->>'id')::uuid FROM jsonb_array_elements(a.payload->'invoices'));
  ELSIF a.dossier_id IS NOT NULL THEN
    UPDATE public.dossiers SET derniere_ecriture = now() WHERE id = a.dossier_id AND fiduciaire_user_id = a.owner_id;
  END IF;
  RETURN to_jsonb(a);
END;
$$;
REVOKE ALL ON FUNCTION public.complete_chat_workflow_action(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_chat_workflow_action(uuid, uuid, jsonb) TO service_role;

insert into public.app_schema_version(singleton, version, applied_at)
values (true, 129, now())
on conflict (singleton) do update set version = excluded.version, applied_at = excluded.applied_at;
notify pgrst, 'reload schema';
