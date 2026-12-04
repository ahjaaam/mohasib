import Image from "next/image";
import Link from "next/link";
import PublicNavbar from "@/components/PublicNavbar";
import { seoMetadata } from "@/lib/seo";
import DemoRequestForm from "./DemoRequestForm";
import styles from "./demo.module.css";

export const metadata = seoMetadata({
  title: "Réserver une démo — Mohasib",
  description: "Découvrez comment Mohasib simplifie votre gestion. Présentez-nous votre activité pour organiser une démonstration avec notre équipe.",
  path: "/demo",
});

export default function DemoPage() {
  return (
    <div className={styles.page}>
      <div className={styles.header}><PublicNavbar reserveSpace={false} /></div>
      <main className={styles.main}>
        <Image src="/images/homepage-team-collaboration.webp" alt="" fill priority sizes="100vw" className={styles.background} />
        <div className={styles.overlay} />
        <div className={styles.layout}>
          <div className={styles.intro}>
            <p className={styles.eyebrow}>Mohasib, à vos côtés</p>
            <h1>La puissance de l’IA pour votre gestion.<br /><span>Vous gardez le contrôle.</span></h1>
            <p>Découvrez une façon plus simple de facturer, suivre vos paiements et préparer votre comptabilité.</p>
          </div>
          <section className={styles.card} aria-labelledby="demo-form-title">
            <h2 id="demo-form-title">Réservez une démo</h2>
            <p className={styles.description}>Parlez-nous de votre activité. Notre équipe vous recontactera pour organiser votre démonstration.</p>
            <DemoRequestForm />
            <p className={styles.privacy}>Les informations de ce formulaire nous permettent de répondre à votre demande. Consultez nos <Link href="/cgu">conditions d’utilisation</Link> et notre <Link href="/confidentialite">politique de confidentialité</Link>.</p>
          </section>
        </div>
      </main>
    </div>
  );
}
