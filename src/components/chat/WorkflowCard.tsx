"use client";

import { useEffect, useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { finalizeDraftInvoice } from "@/lib/invoice-booking-client";
import { isWorkflowExpired, invoicePreviewAmounts, workflowMoney, type WorkflowAction, type InvoicePreview, type EmailPreview } from "@/lib/chat-workflows";
import { DISCOUNT_TYPES, DISCOUNT_LABELS, type DiscountType, type DiscountMode } from "@/lib/invoice-discounts";
import { INVOICE_VAT_TREATMENT_OPTIONS } from "@/lib/invoice-vat-treatment";
import ManzaInvoicePayment from "@/components/ManzaInvoicePayment";
import { integrationsPath } from "../../lib/workspace-integrations";
import CorrectionWorkflowCard from "./CorrectionWorkflowCard";
import PaymentWorkflowCard from "./PaymentWorkflowCard";
import styles from "./WorkflowCard.module.css";

type Props = { action: WorkflowAction; disabled?: boolean; onChange: (action: WorkflowAction) => void };
export default function WorkflowCard(props: Props) {
  if (props.action.payload.kind === "invoice_correction") return <CorrectionWorkflowCard {...props} action={props.action as WorkflowAction & { payload: import("@/lib/chat-workflows").CorrectionPreview }} />;
  if (props.action.payload.kind === "record_payment") return <PaymentWorkflowCard {...props} action={props.action as WorkflowAction & { payload: import("@/lib/chat-workflows").PaymentPreview }} />;
  return <InvoiceEmailWorkflowCard {...props} action={props.action as WorkflowAction & { payload: InvoicePreview | EmailPreview }} />;
}
function InvoiceEmailWorkflowCard({ action, disabled = false, onChange }: Omit<Props, "action"> & { action: WorkflowAction & { payload: InvoicePreview | EmailPreview } }) {
  const payload = action.payload;
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const recipientInputRef = useRef<HTMLInputElement>(null);
  const recipientMissing = payload.kind !== "invoice_draft" && !payload.recipient.trim();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(action.notice ?? "");
  const [emitted, setEmitted] = useState(false);
  const [emailRequested, setEmailRequested] = useState(false);
  const [mailboxId, setMailboxId] = useState("");
  const senders = payload.kind !== "invoice_draft" ? payload.senders ?? [] : [];
  const mailboxes = senders.filter((sender) => sender.id !== "mohasib");
  const mailbox = mailboxes.find((sender) => sender.id === mailboxId) ?? mailboxes.find((sender) => sender.available) ?? mailboxes[0];
  const mohasibSender = senders.find((sender) => sender.id === "mohasib");
  const connectUrl = integrationsPath(action.dossier_id);
  const [due, setDue] = useState(payload.kind === "invoice_draft" ? payload.due_date : "");
  const tax = payload.kind === "invoice_draft" && [0, 7, 10, 14, 20].includes(payload.tax_rate) ? payload.tax_rate : 20;
  const [discountType, setDiscountType] = useState<DiscountType>(payload.kind === "invoice_draft" ? payload.discount_type ?? "none" : "none");
  const [discountMode, setDiscountMode] = useState<DiscountMode>(payload.kind === "invoice_draft" ? payload.discount_mode ?? "percent" : "percent");
  const [discountValue, setDiscountValue] = useState(payload.kind === "invoice_draft" ? payload.discount_value ?? 0 : 0);
  const [vatTreatment, setVatTreatment] = useState(payload.kind === "invoice_draft" ? payload.vat_treatment ?? "" : "");
  const editedOptions = { discount_type: discountType, discount_mode: discountMode, discount_value: discountType === "none" ? 0 : discountValue, vat_treatment: vatTreatment || null };
  const [items, setItems] = useState(payload.kind === "invoice_draft" ? payload.items : []);
  const [recipient, setRecipient] = useState(payload.kind !== "invoice_draft" ? payload.recipient : "");
  const [subject, setSubject] = useState(payload.kind !== "invoice_draft" ? payload.subject : "");
  const [message, setMessage] = useState(payload.kind !== "invoice_draft" ? payload.message : "");
  const expired = action.status === "pending" && isWorkflowExpired(action);
  const pending = action.status === "pending" && !expired;
  const locked = busy || disabled;
  useEffect(() => {
    if (editing && recipientMissing) recipientInputRef.current?.focus();
  }, [editing, recipientMissing]);
  useEffect(() => {
    if (!pending || payload.kind === "invoice_draft" || disabled) return;
    let controller: AbortController | null = null;
    const refreshSenders = async () => {
      if (document.visibilityState === "hidden") return;
      controller?.abort();
      const requestController = new AbortController();
      controller = requestController;
      try {
        const response = await fetch(`/api/chat/actions/${encodeURIComponent(action.id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: "status" }), signal: requestController.signal });
        if (response.ok) {
          const result = await response.json();
          if (!requestController.signal.aborted) onChange(result.action);
        }
      } catch { /* Preserve the draft; retry on focus, visibility or reconnection. */ }
    };
    void refreshSenders();
    window.addEventListener("focus", refreshSenders);
    window.addEventListener("online", refreshSenders);
    document.addEventListener("visibilitychange", refreshSenders);
    return () => {
      controller?.abort();
      window.removeEventListener("focus", refreshSenders);
      window.removeEventListener("online", refreshSenders);
      document.removeEventListener("visibilitychange", refreshSenders);
    };
  }, [action.id, disabled, onChange, payload.kind, pending]);
  let editedTotal: number | null = null;
  if (editing && payload.kind === "invoice_draft") {
    try { editedTotal = invoicePreviewAmounts({ items, ...editedOptions }, tax).total; } catch { /* Form validation explains invalid lines when submitting. */ }
  }
  async function run(operation: string, input: Record<string, unknown> = {}) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/chat/actions/${encodeURIComponent(action.id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation, input }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "L’action n’a pas pu être terminée.");
      onChange(result.action);
      setNotice(result.action.notice || "");
      setEditing(false);
      if (operation === "prepare_email") setEmailRequested(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Service indisponible.");
      if (operation === "confirm") {
        try {
          const status = await fetch(`/api/chat/actions/${encodeURIComponent(action.id)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: "status" }) });
          if (status.ok) onChange((await status.json()).action);
        } catch { /* Keep the original error visible when the connection is unavailable. */ }
      }
    }
    finally { setBusy(false); busyRef.current = false; }
  }
  function confirmEmail(input: Record<string, unknown>) {
    if (recipientMissing) {
      setNotice("Ajoutez l’adresse email du destinataire, puis actualisez l’aperçu avant de confirmer l’envoi.");
      setEditing(true);
      return;
    }
    void run("confirm", input);
  }
  async function emitInvoice() {
    if (busyRef.current || !action.result?.invoice_id) return;
    busyRef.current = true; setBusy(true); setError("");
    try {
      await finalizeDraftInvoice(action.result.invoice_id, action.dossier_id);
      setEmitted(true);
      setNotice("Facture émise. Vous pouvez préparer son email pour le vérifier avant l’envoi.");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "L’émission a échoué."); }
    finally { busyRef.current = false; setBusy(false); }
  }
  if (payload.kind === "invoice_draft" && action.status === "completed" && action.result?.invoice_id && (action.result.issued || emitted)) {
    const pdfUrl = `/api/invoices/${encodeURIComponent(action.result.invoice_id)}/pdf`;
    return <section className={styles.card} aria-label="Facture créée" aria-busy={busy}>
      <div className={styles.header}><div><h3>Facture {action.result.number}</h3><p>{payload.client_name} · {workflowMoney(payload.total)} TTC</p></div><span className={styles.badge}>Émise</span></div>
      <iframe className={styles.invoicePdf} src={`${pdfUrl}?preview=1`} title={`PDF de la facture ${action.result.number}`} />
      <div className={styles.actions}>
        <a className={styles.primary} href={pdfUrl}>Télécharger le PDF</a>
        <a href={`${pdfUrl}?preview=1`} target="_blank" rel="noopener noreferrer">Ouvrir le PDF</a>
        {action.result.href && <a href={action.result.href}>Ouvrir la facture</a>}
        <button type="button" disabled={locked || emailRequested} onClick={() => void run("prepare_email")}>Préparer l’email</button>
      </div>
      <ManzaInvoicePayment key={action.result.invoice_id} invoiceId={action.result.invoice_id} dossierId={action.dossier_id} disabled={locked} />
      {error && <p className={styles.error} role="alert">{error}</p>}
      {notice && <p className={styles.hint} role="status">{notice}</p>}
    </section>;
  }
  const title = payload.kind === "invoice_draft" ? (payload.issue_on_create ? "Création de la facture à terminer" : "Facture à vérifier") : payload.kind === "payment_reminder" ? "Relance à vérifier" : "Email de facture à vérifier";
  if (action.status === "cancelled") return <section className={styles.card} aria-label={title}><p className={styles.hint}>{notice || `${title} — aperçu remplacé ou annulé.`}</p></section>;
  return (
    <section className={styles.card} aria-label={title} aria-busy={busy}>
      {payload.kind === "invoice_draft" && !payload.issue_on_create && pending && !editing && <div className={styles.toolbar}><button type="button" className={styles.editAction} disabled={locked} onClick={() => setEditing(true)}><Pencil size={14} aria-hidden="true" />Modifier</button></div>}
      {payload.kind !== "payment_reminder" && <div className={styles.header}>
        <div><h3>{title}</h3><p>{payload.client_name}</p></div>
        <span className={styles.badge}>{action.status === "completed" ? (payload.kind === "invoice_draft" ? "Enregistrée" : "Envoi confirmé") : action.status === "processing" ? "En cours" : expired ? "Expiré" : payload.kind === "invoice_draft" ? "À confirmer" : "Brouillon"}</span>
      </div>}
      {payload.kind === "invoice_draft" ? (
        <>
          <div className={styles.meta}>Émission : {payload.issue_date} · Échéance : {payload.due_date} · {new Set(payload.items.map(line => line.tva_rate)).size > 1 ? "TVA par ligne" : `TVA : ${payload.tax_rate} %`}</div>
          {editing ? (
            <div className={styles.form}>
              {items.map((line, index) => (
                <div key={index} className={styles.lineEditor}>
                  <label>Description<input value={line.description} maxLength={500} onChange={(event) => setItems((current) => current.map((item, i) => i === index ? { ...item, description: event.target.value } : item))} /></label>
                  <label>Quantité<input type="number" min="0.001" step="any" value={line.quantity} onChange={(event) => setItems((current) => current.map((item, i) => i === index ? { ...item, quantity: Number(event.target.value) } : item))} /></label>
                  <label>Prix unitaire HT<input type="number" min="0" step="0.01" value={line.unit_price} onChange={(event) => setItems((current) => current.map((item, i) => i === index ? { ...item, unit_price: Number(event.target.value) } : item))} /></label>
                  <label>TVA de la ligne<select value={line.tva_rate} onChange={event => setItems(current => current.map((item, i) => i === index ? { ...item, tva_rate: Number(event.target.value) } : item))}>{[0, 7, 10, 14, 20].map(rate => <option key={rate} value={rate}>{rate} %</option>)}</select></label>
                  {items.length > 1 && <button type="button" onClick={() => setItems((current) => current.filter((_, i) => i !== index))} aria-label={`Supprimer la ligne ${index + 1}`}>Supprimer</button>}
                </div>
              ))}
              {items.length < 30 && <button type="button" onClick={() => setItems((current) => [...current, { description: "", quantity: 1, unit_price: 0, amount: 0, tva_rate: tax }])}>Ajouter une ligne</button>}
              <label>Échéance<input type="date" min={payload.issue_date} value={due} onChange={(event) => setDue(event.target.value)} /></label>
              <label>Réduction<select value={discountType} onChange={event => setDiscountType(event.target.value as DiscountType)}>{DISCOUNT_TYPES.map(type => <option key={type} value={type}>{DISCOUNT_LABELS[type]}</option>)}</select></label>
              {discountType !== "none" && <><label>Mode de réduction<select value={discountMode} onChange={event => setDiscountMode(event.target.value as DiscountMode)}><option value="percent">Pourcentage</option><option value="amount">Montant HT (MAD)</option></select></label><label>Valeur de réduction<input type="number" min="0" step="0.01" value={discountValue} onChange={event => setDiscountValue(Number(event.target.value))} /></label></>}
              {items.some(line => line.tva_rate === 0) && <label>Traitement de TVA à 0 %<select value={vatTreatment} onChange={event => setVatTreatment(event.target.value)}><option value="">À préciser avant émission</option>{INVOICE_VAT_TREATMENT_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>}
              {editedTotal !== null && <p>Total estimé : <strong>{workflowMoney(editedTotal)}</strong></p>}
            </div>
          ) : <div className={styles.lines}>{payload.items.map((line, index) => <div key={index}><span>{line.description}<small>{line.quantity} × {workflowMoney(line.unit_price)} HT · TVA {line.tva_rate} %</small></span><strong>{workflowMoney(line.amount)}</strong></div>)}</div>}
          <dl className={styles.totals}><div><dt>Total HT</dt><dd>{workflowMoney(payload.subtotal)}</dd></div>{Number(payload.discount_amount ?? 0) > 0 && <><div><dt>{DISCOUNT_LABELS[payload.discount_type ?? "reduction"]}</dt><dd>− {workflowMoney(payload.discount_amount!)}</dd></div><div><dt>Net HT</dt><dd>{workflowMoney(payload.subtotal - payload.discount_amount!)}</dd></div></>}<div><dt>TVA</dt><dd>{workflowMoney(payload.tax_amount)}</dd></div><div><dt>Total TTC</dt><dd>{workflowMoney(payload.total)}</dd></div></dl>
          {pending && <p className={styles.hint}>{payload.issue_on_create ? "La création n’est pas terminée. Reprenez cette facture pour terminer son émission." : "Aucune facture enregistrée. Vérifiez les lignes et l’échéance avant de confirmer."}</p>}
        </>
      ) : (
        <>
          {payload.sender && action.status === "processing" && <p className={styles.hint}>Envoi depuis {payload.sender.email}{payload.sender.id === "mohasib" ? " via Mohasib" : ""} — résultat à vérifier.</p>}
          {editing ? <div className={styles.form}>
            <label>Destinataire<input ref={recipientInputRef} type="email" value={recipient} maxLength={254} onChange={(event) => setRecipient(event.target.value)} /></label>
            <label>Objet<input value={subject} maxLength={200} onChange={(event) => setSubject(event.target.value)} /></label>
            <label>Message<textarea aria-label="Message" rows={9} value={message} maxLength={10000} onChange={(event) => setMessage(event.target.value)} /></label>
          </div> : <div className={`${styles.email} ${payload.kind === "payment_reminder" ? styles.reminderEmail : ""}`}>
            <div className={styles.emailHeader}>
              <div className={styles.emailDetails}><p><strong>À :</strong> {payload.recipient || "Adresse à renseigner"}</p><p><strong>Objet :</strong> {payload.subject}</p></div>
              {pending && <button type="button" className={styles.editAction} disabled={locked} onClick={() => setEditing(true)}><Pencil size={14} aria-hidden="true" />Modifier</button>}
            </div>
            <p className={styles.body}>{payload.message}</p>
          </div>}
          {pending && <p className={styles.hint}>Aucun email envoyé. L’envoi nécessite votre confirmation.</p>}
        </>
      )}
      {error && <p className={styles.error} role="alert">{error}</p>}
      {notice && <p className={styles.hint} role="status">{notice}</p>}
      {action.status === "processing" && <div className={styles.actions}><p className={styles.hint}>{payload.kind === "invoice_draft" ? "La création peut être reprise sans créer une seconde facture." : "Le résultat reste à vérifier. Pour éviter un doublon, ne préparez pas un second envoi."}</p><button type="button" disabled={locked} onClick={() => void run(payload.kind === "invoice_draft" && payload.issue_on_create ? "resume" : "status")}>{payload.kind === "invoice_draft" && payload.issue_on_create ? "Reprendre la création" : "Vérifier le statut"}</button></div>}
      {pending && <div className={styles.actions}>
        {editing ? <>
          <button type="button" disabled={locked} className={styles.primary} onClick={() => void run("revise", payload.kind === "invoice_draft" ? { items, tax_rate: tax, due_date: due, ...editedOptions } : { recipient, subject, message })}>Actualiser l’aperçu</button>
          <button type="button" disabled={locked} onClick={() => setEditing(false)}>Retour à l’aperçu</button>
        </> : <>
          {payload.kind === "invoice_draft" ? <button type="button" className={styles.primary} disabled={locked} onClick={() => void run("confirm")}>{busy ? "Traitement…" : payload.issue_on_create ? "Terminer la création" : "Enregistrer le brouillon"}</button> : <div className={styles.senderChoices}>
            {mailboxes.length > 1 && <label>Adresse d’envoi<select aria-label="Adresse d’envoi" value={mailbox?.id ?? ""} disabled={locked} onChange={(event) => setMailboxId(event.target.value)}>{mailboxes.map((sender) => <option key={sender.id} value={sender.id}>{sender.email} ({sender.id === "gmail" ? "Gmail" : "Outlook"})</option>)}</select></label>}
            <div>
              {mailbox ? <button type="button" className={styles.primary} disabled={locked || !mailbox.available} onClick={() => confirmEmail( { sender: mailbox.id, sender_email: mailbox.email })}>{busy ? "Traitement…" : `Envoyer depuis ${mailbox.email}`}</button> : <a className={styles.primary} href={connectUrl} target="_blank" rel="noopener noreferrer">Connecter mon adresse pour envoyer</a>}
              {mailbox?.available && <p className={styles.hint}><a href={mailbox.connect_url}>Reconnecter cette adresse</a></p>}
              {mailbox && !mailbox.available && <p className={styles.hint}>{mailbox.reason} <a href={mailbox.connect_url}>Autoriser l’envoi</a></p>}
            </div>
            <div>
              <button type="button" title={mohasibSender?.available ? undefined : mohasibSender?.reason || "Service d’envoi momentanément indisponible"} disabled={locked || !mohasibSender?.available} onClick={() => confirmEmail( { sender: "mohasib", sender_email: mohasibSender?.email, sender_reply_to: mohasibSender?.reply_to })}>{busy ? "Traitement…" : "Envoyer depuis Mohasib"}</button>

            </div>
          </div>}
        </>}
      </div>}
      {action.status === "completed" && action.result && <div className={styles.receipt} role="status">
        {payload.kind === "invoice_draft" ? <>
          <p><strong>{action.result.number}</strong> — brouillon enregistré.</p>
          <div className={styles.actions}>
            {action.result.href && <a href={action.result.href}>Ouvrir la facture</a>}
            {!emitted && <button type="button" disabled={locked} onClick={() => void emitInvoice()}>Émettre et comptabiliser</button>}
            <button type="button" disabled={locked || emailRequested} onClick={() => void run("prepare_email")}>Préparer l’email</button>
          </div>
          {!emitted && <small>L’émission comptabilise la facture. Préparez ensuite l’email pour le vérifier avant l’envoi.</small>}
        </> : <><p>Envoi accepté par le prestataire à <strong>{action.result.recipient}</strong>.{action.result.sender && <> Depuis <strong>{action.result.sender}</strong>{action.result.sender_provider === "mohasib" ? " via Mohasib" : ""}.</>}</p><small>{action.result.completed_at ? new Date(action.result.completed_at).toLocaleString("fr-MA", { timeZone: "Africa/Casablanca" }) : ""} · {action.result.reference_type === "mohasib" ? "Référence Mohasib" : "Référence"} : {action.result.email_id}</small></>}
      </div>}
    </section>
  );
}
