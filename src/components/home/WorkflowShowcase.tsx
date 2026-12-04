import { BarChart3, Check, FileText, Landmark, Mail } from "lucide-react";
import styles from "./WorkflowShowcase.module.css";

const Status = ({ tone, children }: { tone: "success" | "warning" | "neutral"; children: React.ReactNode }) => (
  <span className={`${styles.status} ${styles[tone]}`}>{children}</span>
);

function SupplierVisual() {
  return (
    <div className={styles.visualStack}>
      <div className={`${styles.panel} ${styles.offsetRight}`}>
        <div className={styles.panelHeading}><span>Boîte de réception</span><span>09:14</span></div>
        <strong>Sotrafil SARL — Facture FA-2026-0412</strong>
        <span className={styles.attachment}><FileText size={12} /> facture-0412.pdf</span>
      </div>
      <div className={`${styles.darkPanel} ${styles.offsetLeft}`}>
        <span className={styles.goldLabel}>Extraction</span>
        <div className={styles.dataRow}><span>Total TTC</span><strong>14 400,00 MAD</strong></div>
        <div className={styles.dataRow}><span>Écriture</span><strong>6111 / 4411</strong></div>
      </div>
      <div className={styles.validation}><strong>Prêt à valider</strong><Check size={14} /></div>
    </div>
  );
}

function TransactionsVisual() {
  return (
    <div className={styles.visualStack}>
      <div className={styles.panel}>
        <div className={styles.panelHeading}><span>Relevé — Attijariwafa</span><span>Août</span></div>
        <div className={styles.transaction}><span>Virement Sotrafil</span><strong>-14 400,00</strong><Status tone="success">Classée</Status></div>
        <div className={`${styles.transaction} ${styles.highlight}`}><span>Paiement TPE 04/08</span><strong>-2 180,00</strong><Status tone="warning">À catégoriser</Status></div>
        <div className={styles.transaction}><span>Prélèvement CNSS</span><strong>-8 940,00</strong><Status tone="neutral">Importée</Status></div>
      </div>
      <div className={`${styles.darkPanel} ${styles.matchLine}`}>
        <Landmark size={14} /><span>128 mouvements importés</span><small>Août</small>
      </div>
    </div>
  );
}

function BillingVisual() {
  return (
    <div className={styles.billingGrid}>
      <div className={styles.invoicePanel}>
        <span className={styles.miniLabel}>Facture</span><strong>FC-2026-0087</strong>
        <div className={styles.invoiceRow}><span>Prestation</span><span>9 500,00</span></div>
        <div className={styles.invoiceRow}><span>Maintenance</span><span>2 400,00</span></div>
        <div className={`${styles.invoiceRow} ${styles.invoiceTotal}`}><strong>Total TTC</strong><strong>14 280,00</strong></div>
      </div>
      <div className={styles.billingSide}>
        <div className={styles.stateRow}><span>Payée</span><i className={styles.greenDot} /></div>
        <div className={styles.stateRow}><span>En attente</span><i className={styles.goldDot} /></div>
        <div className={`${styles.stateRow} ${styles.overdue}`}><span>Échue · 12 j</span><i className={styles.redDot} /></div>
        <div className={styles.darkPanel}><span className={styles.goldLabel}>Relance prête</span><small>Facture FC-2026-0081 échue</small></div>
      </div>
    </div>
  );
}

function FinanceVisual() {
  const bars = [[34, 22], [42, 26], [30, 31], [52, 28], [46, 33], [58, 30]];
  return (
    <div className={styles.visualStack}>
      <div className={styles.metrics}>
        <div><span>Trésorerie</span><strong>318 400 <small>MAD</small></strong></div>
        <div><span>Encaissé</span><strong>146 200 <small>MAD</small></strong></div>
        <div><span>Charges</span><strong>98 750 <small>MAD</small></strong></div>
      </div>
      <div className={`${styles.panel} ${styles.chartPanel}`}>
        <div className={styles.panelHeading}><span>Produits / charges</span><span>6 mois</span></div>
        <div className={styles.chart}>
          {bars.map(([income, expense], index) => (
            <span className={styles.barPair} key={index}>
              <i style={{ height: income, background: index === bars.length - 1 ? "#0D1526" : "#C8924A" }} />
              <i style={{ height: expense }} />
            </span>
          ))}
        </div>
      </div>
      <div className={styles.validation}>Charges fournisseurs +18 % vs juillet</div>
    </div>
  );
}

const workflows = [
  { label: "Achats et notes de frais", title: "Passez de la facture reçue à l’écriture préparée", description: "Mohasib collecte vos pièces, extrait les données utiles et prépare la saisie. Vous contrôlez avant validation.", icon: Mail, visual: SupplierVisual },
  { label: "Transactions", title: "Importez, vérifiez et rapprochez vos mouvements", description: "Mohasib lit vos relevés, organise les entrées et sorties et vous aide à les relier aux factures et justificatifs.", icon: Landmark, visual: TransactionsVisual },
  { label: "Facturation et recouvrement", title: "Suivez chaque facture jusqu’au paiement", description: "Créez vos factures, suivez leurs échéances et préparez vos relances dans le même espace.", icon: FileText, visual: BillingVisual },
  { label: "Pilotage financier", title: "Repérez rapidement ce qui mérite votre attention", description: "Suivez vos indicateurs à jour et identifiez les écarts à analyser sans reconstruire vos tableaux à la main.", icon: BarChart3, visual: FinanceVisual },
] as const;

export default function WorkflowShowcase() {
  return (
    <section id="six-automatisations" className={styles.section} aria-labelledby="home-workflows-title">
      <div className={styles.heading}>
        <p className={styles.eyebrow}>Six flux réunis dans une plateforme</p>
        <h2 id="home-workflows-title">Automatisez les tâches répétitives. Concentrez-vous sur les décisions.</h2>
        <p>Mohasib relie vos documents, vos paiements et votre comptabilité pour que votre équipe sache quoi contrôler et quoi faire ensuite.</p>
      </div>

      <div className={styles.grid}>
        {workflows.map(({ label, title, description, icon: Icon, visual: Visual }) => (
          <article className={styles.card} key={label}>
            <div className={styles.copy}>
              <div className={styles.category}><Icon size={16} strokeWidth={1.7} /><span>{label}</span></div>
              <h3>{title}</h3>
              <p>{description}</p>
            </div>
            <div className={styles.visual} aria-hidden="true"><Visual /></div>
          </article>
        ))}
      </div>
    </section>
  );
}
