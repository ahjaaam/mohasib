import { whatsappUrl } from "@/lib/public-urls";
import Link from "next/link";
import PublicFooter from "@/components/PublicFooter";
import PublicNavbar from "@/components/PublicNavbar";
import PricingPlans from "./PricingPlans";
import styles from "./tarifs.module.css";

export default function TarifsPage() {
  return (
    <div className={styles.page}>
      <PublicNavbar />
      <main>
        <header className={styles.hero}>
          <h1>Des tarifs adaptés à votre façon de travailler</h1>
          <p>Commencez simplement, puis passez à l’offre supérieure à mesure que vos besoins évoluent.</p>
        </header>
        <PricingPlans />
        <section className={styles.help} aria-labelledby="pricing-help-title">
          <h2 id="pricing-help-title">Besoin d’aide pour choisir ?</h2>
          <Link href={whatsappUrl()}>Parlons de votre activité ↗</Link>
        </section>
      </main>
      <PublicFooter />
    </div>
  );
}
