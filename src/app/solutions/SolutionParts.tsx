import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { allSolutions, solutionPath } from "@/lib/solutions";
import { appUrl, invoicingUrl, whatsappUrl } from "@/lib/public-urls";
import styles from "./solutions.module.css";

const featureSolutions = allSolutions.filter(({ slug }) => slug !== "assistant");

export function RelatedSolutions({ exclude }: { exclude: string }) {
  return (
    <section className={styles.related} aria-labelledby="related-title">
      <h2 id="related-title">Découvrez aussi</h2>
      <nav aria-label="Autres solutions" className={styles.relatedLinks}>
        {featureSolutions.filter(({ slug }) => slug !== exclude).map(({ slug, label }) => (
          <Link key={slug} href={solutionPath(slug)}>{label}</Link>
        ))}
      </nav>
    </section>
  );
}

export function AssistantBridge() {
  return (
    <section className={styles.section} aria-labelledby="bridge-title">
      <h2 id="bridge-title">Un seul assistant pour tout faire avancer</h2>
      <p>Vos factures, vos paiements et vos transactions partagent le même espace. Une conversation avec Mohasib vous aide à comprendre vos données et à préparer la prochaine étape.</p>
      <Link href={solutionPath("assistant")} className={styles.textLink}>Découvrir l’assistant <ArrowUpRight size={13} aria-hidden="true" /></Link>
    </section>
  );
}

export function SolutionCTA({ invoicing = false }: { invoicing?: boolean }) {
  return (
    <aside className={styles.contact} aria-labelledby="cta-title">
      <h2 id="cta-title">Commencez avec Mohasib</h2>
      <p>Une question sur votre activité ou sur nos outils ? Nous sommes là pour vous accompagner.</p>
      <div className={styles.actions}>
        <a href={invoicing ? invoicingUrl() : appUrl("/inscription")} className={styles.textLink}>{invoicing ? "Créer une facture gratuitement" : "Créer mon compte"} <ArrowUpRight size={13} aria-hidden="true" /></a>
        <Link href={whatsappUrl()} className={styles.textLink}>Nous contacter <ArrowUpRight size={13} aria-hidden="true" /></Link>
      </div>
    </aside>
  );
}
