"use client";

import { useEffect, useState } from "react";
import { Text } from "@astryxdesign/core/Text";
import WorkspaceFormDrawer from "@/components/WorkspaceFormDrawer";
import { createClient } from "@/lib/supabase/client";
import { getInvoiceNumberPrefix, getNextInvoiceDocumentNumber } from "@/lib/document-numbers";
import { WorkspaceHrefContext } from "@/hooks/useWorkspaceState";
import { PERMISSION_DENIED_MESSAGE, usePermissions } from "@/hooks/usePermissions";
import type { Client } from "@/types";
import NewInvoiceForm from "./NewInvoiceForm";

interface FormData {
  clients: Pick<Client, "id" | "name" | "email" | "invoice_payment_delay">[];
  numberingPrefix: string;
  nextNumber: string;
  paymentDelay: string | null;
  paymentMethod: string | null;
}

interface Props {
  open: boolean;
  userId: string;
  dossierId?: string;
  clientId: string | null;
  backHref: string;
  onClose: () => void;
  onSaved: () => void;
}

type ContentProps = Omit<Props, "open"> & {
  saving: boolean;
  setSaving: (saving: boolean) => void;
};

function InvoiceDrawerContent({ userId, dossierId, clientId, backHref, onClose, onSaved, saving, setSaving }: ContentProps) {
  const [data, setData] = useState<FormData | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const supabase = createClient();
      const query = supabase.from("clients").select("id, name, email, invoice_payment_delay").order("name");
      const paymentSettings = supabase.from(dossierId ? "dossiers" : "companies")
        .select("invoice_payment_delay, invoice_payment_method")
        .eq(dossierId ? "id" : "user_id", dossierId ?? userId)
        .maybeSingle();
      const [clients, numberingPrefix, { data: payment }] = await Promise.all([
        dossierId ? query.eq("dossier_id", dossierId) : query.eq("user_id", userId).is("dossier_id", null),
        getInvoiceNumberPrefix(supabase, { userId, dossierId }),
        paymentSettings,
      ]);
      if (clients.error) throw clients.error;

      const nextNumber = await getNextInvoiceDocumentNumber(supabase, { prefix: numberingPrefix, userId, dossierId });
      if (!cancelled) {
        setData({
          clients: clients.data,
          numberingPrefix,
          nextNumber,
          paymentDelay: payment?.invoice_payment_delay ?? null,
          paymentMethod: payment?.invoice_payment_method ?? null,
        });
      }
    }

    load().catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [dossierId, userId]);

  if (failed) return <p role="alert">Impossible de charger la facture. Fermez le panneau et réessayez.</p>;
  if (!data) return <p role="status">Chargement de la facture…</p>;

  const draftHref = `${backHref}/nouvelle${clientId ? `?client_id=${encodeURIComponent(clientId)}` : ""}`;
  return (
    <WorkspaceHrefContext.Provider value={draftHref}>
      <NewInvoiceForm
        {...data}
        userId={userId}
        dossierId={dossierId}
        requestedClientId={clientId}
        backHref={backHref}
        onClose={onClose}
        onSaved={onSaved}
        saving={saving}
        setSaving={setSaving}
      />
    </WorkspaceHrefContext.Provider>
  );
}

export default function NewInvoiceDrawer({ open, onClose, ...props }: Props) {
  const { can } = usePermissions();
  const [saving, setSaving] = useState(false);

  return (
    <WorkspaceFormDrawer
      title="Nouvelle facture"
      subtitle="Créer et envoyer une facture"
      open={open}
      saving={saving}
      onClose={onClose}
    >
      {open && (can("invoice", "create")
        ? <InvoiceDrawerContent key={JSON.stringify([props.userId, props.dossierId, props.clientId])} onClose={onClose} saving={saving} setSaving={setSaving} {...props} />
        : <Text>{PERMISSION_DENIED_MESSAGE}</Text>)}
    </WorkspaceFormDrawer>
  );
}
