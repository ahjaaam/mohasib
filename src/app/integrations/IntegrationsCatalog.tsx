"use client";

import { useState } from "react";
import { FileSpreadsheet } from "lucide-react";
import { SiWhatsapp } from "react-icons/si";
import { GmailLogo, ManzaLogo, OutlookLogo, YouCanLogo } from "@/components/IntegrationLogos";
import GoogleDriveIcon from "@/components/GoogleDriveIcon";
import { appUrl } from "@/lib/public-urls";
import { WORKSPACE_INTEGRATIONS_PATH } from "@/lib/workspace-integrations";
import styles from "./integrations.module.css";

const categories = ["Toutes", "Email", "Messagerie", "Stockage", "E-commerce", "Paiement", "Comptabilité"] as const;
const integrations = [
  { name: "YouCan", category: "E-commerce", icon: YouCanLogo, color: "#e50970", description: "Connectez votre boutique YouCan pour retrouver vos commandes, clients et statuts dans Mohasib.", href: WORKSPACE_INTEGRATIONS_PATH, action: "Connecter YouCan" },
  { name: "Manza (ex-Zazu)", category: "Paiement", icon: ManzaLogo, color: "#34343c", description: "Ajoutez un lien de paiement à vos factures et suivez les paiements acceptés puis réglés par Manza.", href: WORKSPACE_INTEGRATIONS_PATH, action: "Connecter Manza" },
  { name: "Gmail", category: "Email", icon: GmailLogo, color: "#c53929", description: "Retrouvez vos factures reçues par email directement dans votre espace Achats.", href: WORKSPACE_INTEGRATIONS_PATH, action: "Connecter Gmail" },
  { name: "Outlook", category: "Email", icon: OutlookLogo, color: "#0078d4", description: "Centralisez les factures et reçus de votre boîte Outlook dans Mohasib.", href: WORKSPACE_INTEGRATIONS_PATH, action: "Connecter Outlook" },
  { name: "Google Drive", category: "Stockage", icon: GoogleDriveIcon, color: "#218448", description: "Sauvegardez automatiquement vos documents archivés dans votre Google Drive.", href: WORKSPACE_INTEGRATIONS_PATH, action: "Connecter Google Drive" },
  { name: "WhatsApp", category: "Messagerie", icon: SiWhatsapp, color: "#168544", description: "Partagez vos factures avec vos clients dans la messagerie qu’ils utilisent déjà.", href: "/factures", action: "Voir mes factures" },
  { name: "Excel & exports comptables", category: "Comptabilité", icon: FileSpreadsheet, color: "#217346", description: "Exportez vos journaux, votre grand livre et votre balance pour travailler avec votre comptable.", href: "/exports", action: "Accéder aux exports" },
];

export default function IntegrationsCatalog() {
  const [category, setCategory] = useState<string>("Toutes");
  const filtered = integrations.filter(item => (category === "Toutes" || item.category === category));

  return (
    <section id="catalogue" className={styles.catalog} aria-labelledby="catalog-title">
      <h2 id="catalog-title" className="sr-only">Les intégrations Mohasib</h2>
      <div className={styles.filters} role="group" aria-label="Catégories d’intégrations">{categories.map(item => <button key={item} type="button" aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>)}</div>
      <p className="sr-only" role="status">{filtered.length} intégration{filtered.length > 1 ? "s" : ""}</p>
      <div className={styles.grid}>
        {filtered.map(({ name, category, icon: Icon, color, description, href, action }) => (
          <article key={name} className={styles.card}>
            <a className={styles.cardLink} href={appUrl(href)} aria-label={`${name} — ${action}`}>
              <span className={styles.appIcon} style={{ color }}><Icon size={24} aria-hidden="true" /></span>
              <h3>{name}</h3>
              <p>{description}</p>
              <span className={styles.category}>{category}</span>
            </a>
          </article>
        ))}
      </div>
    </section>
  );
}
