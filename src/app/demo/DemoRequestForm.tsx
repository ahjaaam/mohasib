"use client";

import Link from "next/link";
import { useState } from "react";
import type { FormEvent } from "react";
import { Check, ArrowUpRight } from "lucide-react";
import styles from "./demo.module.css";

export default function DemoRequestForm() {
  const [status, setStatus] = useState<"idle" | "saving" | "success" | "error">("idle");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "saving") return;
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setStatus("saving");
    setError("");
    try {
      const response = await fetch("/api/demo-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || "Votre demande n’a pas pu être envoyée. Veuillez réessayer.");
      }
      setStatus("success");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Une erreur est survenue. Veuillez réessayer.");
      setStatus("error");
    }
  }

  if (status === "success") {
    return (
      <div className={styles.success} role="status">
        <Check size={28} aria-hidden="true" />
        <h3>Merci, votre demande a bien été envoyée.</h3>
        <p>Notre équipe vous recontactera pour convenir d’un créneau et préparer une démo adaptée à vos besoins.</p>
        <Link href="/solutions/assistant">Découvrir l’assistant Mohasib <ArrowUpRight size={14} aria-hidden="true" /></Link>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className={styles.form} aria-busy={status === "saving"}>
      <div className={styles.honeypot} aria-hidden="true">
        <label htmlFor="demo-website">Site web</label><input id="demo-website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      <div className={styles.row}>
        <label className={styles.field} htmlFor="demo-firstName"><span>Prénom *</span><input id="demo-firstName" name="firstName" autoComplete="given-name" required maxLength={80} /></label>
        <label className={styles.field} htmlFor="demo-lastName"><span>Nom *</span><input id="demo-lastName" name="lastName" autoComplete="family-name" required maxLength={80} /></label>
      </div>
      <label className={styles.field} htmlFor="demo-email"><span>E-mail professionnel *</span><input id="demo-email" name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      <div className={styles.row}>
        <label className={styles.field} htmlFor="demo-company"><span>Entreprise</span><input id="demo-company" name="company" autoComplete="organization" maxLength={160} /></label>
        <label className={styles.field} htmlFor="demo-jobTitle"><span>Fonction</span><input id="demo-jobTitle" name="jobTitle" autoComplete="organization-title" maxLength={120} /></label>
      </div>
      <div className={styles.phone}>
        <label className={styles.country} htmlFor="demo-countryCode"><span className="sr-only">Indicatif du pays</span><select id="demo-countryCode" name="countryCode" defaultValue="+212"><option value="+212">🇲🇦 +212</option><option value="+33">🇫🇷 +33</option><option value="+32">🇧🇪 +32</option><option value="+41">🇨🇭 +41</option><option value="+1">🇨🇦 +1</option></select></label>
        <label className={styles.field} htmlFor="demo-phone"><span>Téléphone</span><input id="demo-phone" name="phone" type="tel" autoComplete="tel-national" maxLength={30} /></label>
      </div>
      <label className={styles.field} htmlFor="demo-need"><span>Votre besoin *</span><select id="demo-need" name="need" required defaultValue=""><option value="" disabled>Choisissez le sujet de votre démo</option><option>Découvrir Mohasib</option><option>Facturation et suivi des paiements</option><option>Dépenses et préparation comptable</option><option>Assistant IA</option><option>Offre sur mesure</option></select></label>
      <label className={styles.field} htmlFor="demo-message"><span>Votre message <small>(facultatif)</small></span><textarea id="demo-message" name="message" rows={2} maxLength={3000} /></label>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <button type="submit" className={styles.submit} disabled={status === "saving"}>{status === "saving" ? "Envoi en cours…" : "Demander ma démo"}<ArrowUpRight size={16} aria-hidden="true" /></button>
      <p className={styles.required}>* Champs obligatoires</p>
    </form>
  );
}
