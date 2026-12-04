import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import PublicNavbar from "@/components/PublicNavbar";
import PublicFooter from "@/components/PublicFooter";
import { segmentSolutions } from "@/lib/segment-solutions";
import { allSolutions, solutionPath } from "@/lib/solutions";
import { whatsappUrl } from "@/lib/public-urls";
import { seoMetadata } from "@/lib/seo";
import { AssistantBridge, RelatedSolutions, SolutionCTA } from "../SolutionParts";
import publicStyles from "../../integrations/integrations.module.css";
import styles from "../solutions.module.css";

const pageSolutions = [...allSolutions, ...segmentSolutions];

type Props = { params: Promise<{ slug: string }> };

const solutionArtwork: Record<string, string> = {
  "creation-entreprise": "company-creation",
  domiciliation: "business-address",
  facturation: "invoicing",
  "paiements-echeances": "payments-calendar",
  "depenses-transactions": "transactions",
  documents: "documents-stack",
  "rapports-analyses": "reports-chart",
  assistant: "assistant-chat",
  "pre-comptabilite": "pre-accounting-folder",
};

export function generateStaticParams() {
  return pageSolutions.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const solution = pageSolutions.find((item) => item.slug === slug);
  if (!solution) notFound();
  return seoMetadata({ title: `${solution.label} — Mohasib`, description: solution.description, path: solutionPath(slug) });
}

export default async function SolutionPage({ params }: Props) {
  const { slug } = await params;
  const solution = pageSolutions.find((item) => item.slug === slug);
  if (!solution) notFound();

  const isService = slug === "creation-entreprise" || slug === "domiciliation";

  return (
    <div className={publicStyles.page}>
      <PublicNavbar />
      <main id="main-content">
        <article aria-labelledby="solution-title">
          <header className={publicStyles.hero}>
            {solutionArtwork[slug] && (
              <Image
                className={styles.heroArtwork}
                src={`/images/${solutionArtwork[slug]}.svg`}
                width={228}
                height={192}
                alt=""
              />
            )}
            <h1 id="solution-title">{solution.label}</h1>
            <p>{solution.description}</p>
          </header>
          <div className={styles.article}>
            <p className={styles.lead}>{solution.title}</p>
            {solution.benefits.map(({ title, text }) => (
              <section key={title} className={styles.section}>
                <h2>{title}</h2>
                <p>{text}</p>
              </section>
            ))}
            <section className={styles.section} aria-labelledby="example-title">
              <h2 id="example-title">Commencez par une demande</h2>
              <blockquote>« {solution.prompt} »</blockquote>
              <p className={styles.exampleNote}>{isService ? "Un exemple de demande à partager avec notre équipe." : "Un exemple de question à poser à l’assistant dans votre espace Mohasib."}</p>
            </section>
            {!isService && slug !== "assistant" && <AssistantBridge />}
            <section className={styles.section} aria-labelledby="questions-title">
              <h2 id="questions-title">Vos questions</h2>
              {solution.questions.map(({ question, answer }) => (
                <details key={question} className={styles.question}>
                  <summary>{question}</summary>
                  <p>{answer}</p>
                </details>
              ))}
            </section>
            <RelatedSolutions exclude={slug} />
            {isService ? (
              <aside className={styles.contact} aria-labelledby="service-contact-title">
                <h2 id="service-contact-title">Parlons de votre projet</h2>
                <p>Présentez-nous votre activité et vos besoins pour préparer un échange avec notre équipe.</p>
                <div className={styles.actions}>
                  <Link href="/demo" className={styles.textLink}>Demander un rendez-vous ↗</Link>
                  <a href={whatsappUrl(`Bonjour, je souhaite en savoir plus sur votre accompagnement : ${solution.label}.`)} className={styles.textLink}>Nous contacter ↗</a>
                </div>
              </aside>
            ) : <SolutionCTA invoicing={slug === "facturation"} />}
          </div>
        </article>
      </main>
      <PublicFooter />
    </div>
  );
}
