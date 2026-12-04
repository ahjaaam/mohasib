"use client";
import { useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { PAYMENT_METHODS, workflowMoney, type PaymentPreview, type WorkflowAction } from "@/lib/chat-workflows";
import styles from "./WorkflowCard.module.css";
type Props = { action: WorkflowAction & { payload: PaymentPreview }; disabled?: boolean; onChange: (action: WorkflowAction) => void };
export default function PaymentWorkflowCard({ action, disabled = false, onChange }: Props) {
  const p = action.payload;
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState(p.amount);
  const [date, setDate] = useState(p.payment_date);
  const [method, setMethod] = useState(p.payment_method ?? "");
  const [reference, setReference] = useState(p.reference ?? "");
  const [notes, setNotes] = useState(p.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const busyRef = useRef(false);
  async function run(operation: string) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      const response = await fetch(`/api/chat/actions/${encodeURIComponent(action.id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation, input: operation === "revise" ? { amount, payment_date: date, payment_method: method || null, reference, notes } : {} }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Le règlement n’a pas pu être confirmé.");
      onChange(result.action); setEditing(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Règlement à vérifier.");
      if (operation === "confirm") {
        try {
          const status = await fetch(`/api/chat/actions/${encodeURIComponent(action.id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: "status" }) });
          if (status.ok) onChange((await status.json()).action);
        } catch { /* Retry this same action ID; the database receipt is atomic. */ }
      }
    } finally { busyRef.current = false; setBusy(false); }
  }
  if (action.status === "cancelled") return <section className={styles.card} aria-label="Règlement remplacé"><p>Proposition de règlement remplacée ou annulée.</p></section>;
  const done = action.status === "completed" && action.result?.payment_id;
  const href = action.dossier_id ? `/comptable-pro/dossiers/${action.dossier_id}/factures/${p.invoice_id}` : `/factures/${p.invoice_id}`;
  return <section className={styles.card} aria-label={done ? "Règlement enregistré" : "Règlement à confirmer"} aria-busy={busy}>
    <div className={styles.header} role={done ? "status" : undefined}><div><h3>{done ? "Règlement enregistré" : "Règlement à confirmer"}</h3><p>{p.client_name} · {p.invoice_number}</p></div><span className={styles.badge}>{done ? "Enregistré" : "À confirmer"}</span></div>
    {editing ? <div className={styles.form}>
      <label>Montant reçu en MAD<input type="number" min="0.01" step="0.01" value={amount} onChange={e => setAmount(Number(e.target.value))} /></label>
      <label>Date du paiement<input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      <label>Mode de paiement<select value={method} onChange={e => setMethod(e.target.value)}><option value="">Non précisé</option>{PAYMENT_METHODS.map(m => <option key={m}>{m}</option>)}</select></label>
      <label>Référence<input value={reference} maxLength={200} onChange={e => setReference(e.target.value)} /></label>
      <label>Note<textarea value={notes} maxLength={2000} onChange={e => setNotes(e.target.value)} /></label>
    </div> : <>
      <p className={styles.amount}><strong>{workflowMoney(p.amount)}</strong> · {p.payment_date} · {p.payment_method || "Mode non précisé"}</p>
      {p.reference && <p>Référence : {p.reference}</p>}
      <dl className={styles.totals}>
        {!done && <div><dt>Solde actuel, après règlements et avoirs</dt><dd>{workflowMoney(p.remaining_before)}</dd></div>}
        <div><dt>{done ? "Solde restant après enregistrement" : "Solde après ce règlement"}</dt><dd>{workflowMoney(done ? action.result!.remaining_after ?? p.remaining_after : p.remaining_after)}</dd></div>
      </dl>
    </>}
    {action.notice && <p className={styles.hint} role="status">{action.notice}</p>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.actions}>
      <a href={href}>Ouvrir la facture</a>
      {!done && <>
        {editing ? <><button type="button" disabled={busy || disabled} onClick={() => void run("revise")}>Actualiser le règlement</button><button type="button" disabled={busy || disabled} onClick={() => setEditing(false)}>Retour</button></> : <><button type="button" className={styles.editAction} disabled={busy || disabled} onClick={() => setEditing(true)}><Pencil size={14} aria-hidden="true" />Modifier</button><button type="button" className={styles.primary} disabled={busy || disabled} onClick={() => void run("confirm")}>{busy ? "Enregistrement…" : "Confirmer l’enregistrement"}</button></>}
      </>}
    </div>
    {!done && <p className={styles.hint}>Aucun paiement enregistré avant votre confirmation.</p>}
    {done && <small>Référence du règlement : {action.result!.payment_id}</small>}
  </section>;
}
