import { whatsappUrl } from "@/lib/public-urls";
import type { Metadata } from "next";
import Link from "next/link";
import PublicNavbar from "@/components/PublicNavbar";
import PublicFooter from "@/components/PublicFooter";
import { seoMetadata } from "@/lib/seo";
import IntegrationsCatalog from "./IntegrationsCatalog";
import styles from "./integrations.module.css";

export const metadata: Metadata = seoMetadata({
  title: "Intégrations — Vos outils connectés à Mohasib",
  description: "Connectez Mohasib aux outils que vous utilisez déjà. E-commerce, paiements, emails et exports comptables : simplifiez votre gestion financière au quotidien.",
  path: "/integrations",
});

export default function IntegrationsPage() {
  return (
    <main className={styles.page}>
      <PublicNavbar />
      <header className={styles.hero}>
        <h1>Intégrations</h1>
        <p>Connectez Mohasib aux outils que vous utilisez déjà. De votre boutique en ligne et vos paiements à vos emails et logiciels comptables, nos intégrations simplifient votre gestion financière au quotidien.</p>
      </header>
      <IntegrationsCatalog />
      <section className={styles.request} aria-labelledby="request-title">
        <h2 id="request-title">Il vous manque une intégration ?</h2>
        <Link href={whatsappUrl()}>Suggérer un outil ↗</Link>
      </section>
      <PublicFooter />
    </main>
  );
}
