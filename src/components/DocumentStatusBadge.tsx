const STATUSES: Record<string, { label: string; color: string }> = {
  paid: { label: "Payée", color: "#4ADE80" },
  sent: { label: "En attente", color: "#60A5FA" },
  overdue: { label: "En retard", color: "#F87171" },
  draft: { label: "Brouillon", color: "#9CA3AF" },
  cancelled: { label: "Annulée", color: "#9CA3AF" },
  partiellement_payee: { label: "En attente", color: "#60A5FA" },
  unpaid: { label: "À payer", color: "#F87171" },
  pending: { label: "À vérifier", color: "#FBBF24" },
  due_soon: { label: "Échéance proche", color: "#FBBF24" },
  credited: { label: "Avoir comptabilisé", color: "#4ADE80" },
  brouillon: { label: "Brouillon", color: "#9CA3AF" },
  envoyé: { label: "Envoyé", color: "#60A5FA" },
  accepté: { label: "Accepté", color: "#4ADE80" },
  refusé: { label: "Refusé", color: "#F87171" },
  expiré: { label: "Expiré", color: "#FBBF24" },
};

export default function DocumentStatusBadge({ status, label, documentType }: {
  status: string;
  label?: string;
  documentType?: string | null;
}) {
  const badge = STATUSES[status] ?? { label: status, color: "#9CA3AF" };
  const text = label ?? (documentType === "avoir_client" && status === "sent" ? "Envoyé" : badge.label);

  return (
    <span className="table-status-badge">
      <span
        aria-hidden="true"
        className="mr-1.5 inline-block h-[5px] w-[5px] rounded-full align-middle"
        style={{ backgroundColor: badge.color }}
      />
      {text}
    </span>
  );
}
