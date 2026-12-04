"use client";

import { useId, useState } from "react";
import { appUrl } from "@/lib/public-urls";
import { SIGNUP_PLANS as plans, ANNUAL_DISCOUNT_RATE } from "@/lib/signup-plans";
import styles from "./tarifs.module.css";

const formatMoney = (amount: number) => new Intl.NumberFormat("fr-MA", { maximumFractionDigits: 0 }).format(amount);



const featureDescriptions: Record<string, string> = {
  "Devis, factures et avoirs": "Créez vos documents commerciaux et gérez vos corrections avec des avoirs.",
  "Téléchargement des documents PDF": "Téléchargez vos devis, factures et avoirs au format PDF pour les partager ou les archiver.",
  "Gestion des clients": "Retrouvez les coordonnées de vos clients et leurs documents au même endroit.",
  "Suivi simple des règlements": "Suivez les règlements reçus et les montants restant à payer.",
  "1 entreprise · 1 utilisateur": "Un espace de gestion pour une entreprise, accessible à un utilisateur.",
  "Suivi des paiements et des échéances": "Suivez les sommes encaissées, les factures à régler et leurs dates d’échéance.",
  "Gestion des dépenses et des justificatifs": "Centralisez vos dépenses et les pièces justificatives associées.",
  "100 documents OCR par mois": "Extrayez automatiquement les informations de vos justificatifs, dans la limite de 100 documents par mois.",
  "Tableau de bord et synthèses IA": "Consultez vos indicateurs de gestion et des synthèses générées par l’intelligence artificielle.",
  "Support standard": "Contactez notre équipe pour obtenir de l’aide dans l’utilisation de Mohasib.",
  "Import des relevés bancaires": "Importez vos relevés pour retrouver vos transactions bancaires dans Mohasib.",
  "Affectation des paiements aux factures": "Associez vos paiements aux factures correspondantes pour suivre les montants réglés.",
  "Collecte des documents par email": "Centralisez les documents reçus par email pour faciliter leur traitement.",
  "400 documents OCR par mois": "Extrayez automatiquement les informations de vos justificatifs, dans la limite de 400 documents par mois.",
  "Analyses IA et exports comptables": "Analysez vos données avec l’IA et exportez les informations nécessaires à votre comptable.",
  "1 entreprise · 3 utilisateurs": "Un espace de gestion pour une entreprise, partagé par trois utilisateurs.",
  "Support prioritaire et aide au démarrage": "Bénéficiez d’un traitement prioritaire de vos demandes et d’une aide à la prise en main.",
  "Fonctionnalités selon vos besoins": "Définissez avec notre équipe les fonctionnalités adaptées à votre activité et à vos méthodes de travail.",
  "Volume de documents OCR adapté": "Ajustez le volume de documents à traiter automatiquement en fonction de vos besoins.",
  "Nombre d’entreprises et d’utilisateurs au choix": "Construisez une offre avec le nombre d’entreprises et d’accès nécessaires à votre organisation.",
  "Intégrations et automatisations personnalisées": "Étudiez avec notre équipe les connexions et les automatisations utiles à votre activité.",
  "Accompagnement et support adaptés": "Définissez un accompagnement et un niveau de support adaptés à votre équipe.",
};

function FeatureList({ features }: { features: readonly string[] }) {
  const id = useId();
  const [activeFeature, setActiveFeature] = useState<number | null>(null);

  return (
    <ul className={styles.features}>
      {features.map((feature, index) => (
        <li key={feature} onMouseLeave={() => setActiveFeature(null)}>
          <button
            type="button"
            className={styles.featureLabel}
            aria-describedby={`${id}-${index}`}
            onMouseEnter={() => setActiveFeature(index)}
            onFocus={() => setActiveFeature(index)}
            onBlur={() => setActiveFeature(null)}
            onClick={() => setActiveFeature(index)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setActiveFeature(null);
                event.stopPropagation();
              }
            }}
          >
            {feature}
          </button>
          <span id={`${id}-${index}`} role="tooltip" className={styles.featureTooltip} hidden={activeFeature !== index}>
            {featureDescriptions[feature]}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function PricingPlans() {
  const [yearly, setYearly] = useState(false);

  return (
    <section className={styles.plans} aria-label="Les offres Mohasib">
      <div className={styles.billingToggle} role="group" aria-label="Période de facturation">
        <button type="button" aria-pressed={!yearly} onClick={() => setYearly(false)}>Mensuel</button>
        <button type="button" aria-pressed={yearly} onClick={() => setYearly(true)}>Annuel <span>−20 %</span></button>
      </div>
      <p className="sr-only" role="status">{yearly ? "Paiement annuel : remise de 20 % sur les offres payantes." : "Paiement mensuel."}</p>
      <div className={styles.grid}>
        {plans.map((plan) => {
          const monthlyPrice = yearly ? plan.price * (1 - ANNUAL_DISCOUNT_RATE) : plan.price;
          const annualPrice = monthlyPrice * 12;
          return (
            <article key={plan.name} className={`${styles.card} ${plan.name === "Business" ? styles.featured : ""}`} aria-labelledby={`plan-${plan.name}`}>
              <h2 id={`plan-${plan.name}`}>{plan.name}</h2>
              <p className={styles.description}>{plan.description}</p>
              <p className={styles.price}>
                <strong>{formatMoney(monthlyPrice)}</strong>
                <span>DH / mois {plan.price > 0 && <small>TTC</small>}</span>
              </p>
              <p className={styles.billingNote}>
                {plan.price === 0 ? "Toujours gratuit" : yearly
                  ? `${formatMoney(annualPrice)} DH TTC facturés par an`
                  : "Facturation mensuelle"}
              </p>
              <p className={styles.included}>{plan.included}</p>
              <FeatureList features={plan.features} />
              <a
                className={styles.action}
                href={appUrl(`/inscription?plan=${plan.id}&billing=${yearly ? "yearly" : "monthly"}`)}
              >
                {plan.price === 0 ? "Commencer gratuitement" : `Choisir ${plan.name}`}
              </a>
            </article>
          );
        })}
        <article className={styles.card} aria-labelledby="plan-sur-mesure">
          <h2 id="plan-sur-mesure">Sur mesure</h2>
          <p className={styles.description}>Une offre entièrement adaptée aux besoins de votre entreprise.</p>
          <p className={styles.price}><strong>Sur devis</strong></p>
          <p className={styles.billingNote}>Tarification personnalisée</p>
          <p className={styles.included}>Une solution construite avec vous</p>
          <FeatureList features={[
              "Fonctionnalités selon vos besoins",
              "Volume de documents OCR adapté",
              "Nombre d’entreprises et d’utilisateurs au choix",
              "Intégrations et automatisations personnalisées",
              "Accompagnement et support adaptés",
          ]} />
          <a
            className={styles.action}
            href={appUrl("/inscription?plan=custom")}
          >
            Parlons de vos besoins
          </a>
        </article>
      </div>
    </section>
  );
}
