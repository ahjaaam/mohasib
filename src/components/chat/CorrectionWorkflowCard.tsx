"use client";
import { useRef, useState } from "react";
import { workflowMoney, type CorrectionPreview, type WorkflowAction } from "@/lib/chat-workflows";
import styles from "./WorkflowCard.module.css";
type Props = { action: WorkflowAction & { payload: CorrectionPreview }; disabled?: boolean; onChange: (action: WorkflowAction) => void };
export default function CorrectionWorkflowCard({ action, disabled = false, onChange }: Props) {
  const p = action.payload, credit = p.mode === "credit_note", done = action.status === "completed";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  const originalHref = `${action.dossier_id ? `/comptable-pro/dossiers/${action.dossier_id}` : ""}/factures/${p.invoice_id}`;
  async function confirm() {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      const response = await fetch(`/api/chat/actions/${encodeURIComponent(action.id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: "confirm" }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Correction non confirmée.");
      onChange(result.action);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Correction non confirmée.");
      try {
        const response = await fetch(`/api/chat/actions/${encodeURIComponent(action.id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: "status" }) });
        if (response.ok) {
          const recovered = (await response.json()).action;
          if (recovered.status === "completed") setError("");
          onChange(recovered);
        }
      } catch { /* Retry this same action ID, never create another credit note blindly. */ }
    } finally { busyRef.current = false; setBusy(false); }
  }
  if (action.status === "cancelled") return <section className={styles.card}><p>Proposition de correction remplacée ou annulée.</p></section>;
  const documentId = action.result?.invoice_id;
  const pdf = documentId ? `/api/invoices/${encodeURIComponent(documentId)}/pdf` : null;
  const excess = done ? action.result?.excess_payment ?? 0 : p.excess_payment;
  return <section className={styles.card} aria-label={done ? "Correction confirmée" : "Correction à vérifier"} aria-busy={busy}>
    <div className={styles.header} role={done ? "status" : undefined}><div><h3>{done ? credit ? `Avoir ${action.result?.number} émis` : "Brouillon corrigé" : credit ? "Avoir à confirmer" : "Correction du brouillon à confirmer"}</h3><p>{p.client_name} · {p.invoice_number}</p></div><span className={styles.badge}>{done ? "Confirmée" : "À confirmer"}</span></div>
    <p>{p.reason}</p><p className={styles.meta}>{credit ? `Date de l’avoir : ${p.issue_date}` : `Échéance : ${p.due_date || "Non précisée"}`} · TVA : {p.tax_rate} %</p>
    {!done && <dl className={styles.totals}><div><dt>Total d’origine TTC</dt><dd>{workflowMoney(p.original_total)}</dd></div><div><dt>{credit ? "Avoir proposé TTC" : "Nouveau total du brouillon TTC"}</dt><dd>{workflowMoney(p.total)}</dd></div>{credit && <div><dt>Total après correction</dt><dd>{workflowMoney(p.corrected_total)}</dd></div>}</dl>}
    {!done && <div className={styles.lines}>{p.corrected_items.map((line, index) => <div key={index}><span>{line.description}<small>{line.quantity} × {workflowMoney(line.unit_price)} HT</small></span><strong>{workflowMoney(line.amount)}</strong></div>)}</div>}
    {credit && <p>Solde restant après correction : <strong>{workflowMoney(done ? action.result?.remaining_after ?? p.remaining_after : p.remaining_after)}</strong></p>}
    {excess > 0 && <p className={styles.hint}>Trop-perçu à traiter séparément : <strong>{workflowMoney(excess)}</strong>. Aucun remboursement effectué.</p>}
    {!done && <p className={styles.hint}>{credit ? "Le document d’origine est conservé. Aucun avoir émis avant votre confirmation." : "Aucune modification enregistrée avant votre confirmation. La facture restera en brouillon."}</p>}
    {done && pdf && <iframe className={styles.invoicePdf} src={`${pdf}?preview=1`} title={credit ? "PDF de l’avoir" : "PDF du brouillon corrigé"} />}
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.actions}><a href={originalHref}>Ouvrir la facture d’origine</a>{done && pdf ? <><a className={styles.primary} href={pdf}>{credit ? "Télécharger l’avoir" : "Télécharger le brouillon"}</a><a href={`${pdf}?preview=1`} target="_blank" rel="noopener noreferrer">Ouvrir le PDF</a></> : <button type="button" className={styles.primary} disabled={busy || disabled} onClick={() => void confirm()}>{busy ? "Traitement…" : credit ? "Confirmer et émettre l’avoir" : "Confirmer la correction"}</button>}</div>
  </section>;
}
