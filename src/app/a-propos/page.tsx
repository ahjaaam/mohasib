import type { Metadata } from "next";
import Image from "next/image";
import PublicNavbar from "@/components/PublicNavbar";
import PublicFooter from "@/components/PublicFooter";
import { seoMetadata } from "@/lib/seo";
import integrationStyles from "../integrations/integrations.module.css";
import styles from "./about.module.css";

export const metadata: Metadata = seoMetadata({
  title: "À propos — Une gestion financière plus simple avec Mohasib",
  description: "Découvrez pourquoi nous créons Mohasib : moins de travail manuel, des informations connectées et des chiffres clairs pour faire grandir votre entreprise.",
  path: "/a-propos",
});

export default function AboutPage() {
  return (
    <div className={integrationStyles.page}>
      <PublicNavbar />
      <main lang="fr" dir="ltr" className={styles.content}>
        <article aria-labelledby="about-title">
          <header className={`${integrationStyles.hero} ${styles.hero}`}>
            <h1 id="about-title">À propos de Mohasib</h1>
          </header>

          <div className={styles.conversation}>
            <div className={styles.portrait}>
              <Image
                src="/images/about-portrait.png"
                alt="Portrait du créateur de Mohasib"
                width={800}
                height={800}
                sizes="(max-width: 640px) 72px, (max-width: 800px) 88px, 104px"
              />
            </div>
            <div className={styles.article}>
              <section aria-labelledby="problem-title">
                <h2 id="problem-title">Problème</h2>
                <p className={styles.lead}>
                  Je suis un professionnel de la finance de formation, et je connais ce
                  travail de l’intérieur. Je n’ai jamais eu de mal avec la réflexion :
                  provisionner la trésorerie, répartir les paiements entre les fournisseurs,
                  anticiper ce qui arrive. Ce qui m’usait, c’était tout le reste : ressaisir,
                  rapprocher, relancer, vérifier.
                </p>
              </section>

              <section aria-labelledby="solution-title">
                <h2 id="solution-title">Solution</h2>
                <p>
                  Je ne voulais donc pas créer un énième outil de finance. Je voulais un
                  système où tout reste connecté sans que vous ayez à tout tenir ensemble.
                  Vous ne devriez pas consacrer votre temps à un travail qui ne mène pas
                  à la croissance. Vous devriez avoir de la clarté : les chiffres se
                  présentent d’eux-mêmes, sans que vous ayez à les demander, et quand vous
                  posez une question, la réponse prend quelques minutes, pas des heures.
                </p>
                <p>
                  Factures, reçus, transactions, temps et documents ne doivent pas vivre
                  en silos. Dans Mohasib, ils se renforcent mutuellement et se mettent à
                  jour au fil de l’évolution de votre activité, pour que ce que vous
                  voyez reflète ce qui se passe réellement.
                </p>

                <p>
                  Plus besoin de fouiller dans des tableaux de bord et des rapports.
                  Mohasib vous envoie la bonne information : des synthèses claires, des
                  notifications au bon moment et des signaux qui montrent ce qui a
                  changé, ce qui demande votre attention et ce qui suit son cours. Vous
                  restez informé sans passer votre vie dans un logiciel d’administration.
                </p>

                <p>
                  Mohasib s’insère entre vous et vos interlocuteurs comptables et
                  financiers. Il garde tout organisé et à jour, pour que les échanges
                  soient plus simples et que vos décisions reposent sur des chiffres actuels.
                </p>
              </section>

              <section aria-labelledby="vision-title">
                <h2 id="vision-title">Vision</h2>
                <ul>
                  <li>Moins de travail manuel et répétitif</li>
                  <li>Des données d’entreprise cohérentes et fiables</li>
                  <li>La bonne information au bon moment</li>
                  <li>Une compréhension claire de ce qui se passe, et pourquoi</li>
                </ul>

                <p className={styles.closing}>
                  Surtout, nous créons un logiciel qui travaille discrètement en
                  arrière-plan. Vous ne devriez pas avoir à gérer l’administratif. Votre
                  entreprise doit rester organisée et s’expliquer d’elle-même pendant
                  qu’elle fonctionne.
                </p>
              </section>
            </div>
          </div>
        </article>
      </main>
      <PublicFooter />
    </div>
  );
}
