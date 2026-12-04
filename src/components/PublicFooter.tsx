import Link from "next/link";
import { Grid } from "@astryxdesign/core/Grid";
import { VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { ArrowUpRight } from "lucide-react";
import { Facebook, Instagram, Linkedin } from "lucide-react";
import { appUrl, invoicingUrl, whatsappUrl } from "@/lib/public-urls";
import SidebarLogo from "@/components/SidebarLogo";
import styles from "./PublicFooter.module.css";

const description = "Mohasib simplifie la gestion comptable des entreprises et des cabinets au Maroc. Centralisez vos factures, suivez vos paiements et préparez votre comptabilité avec l’aide de l’IA.";

const homeColumns = [
  { title: "Produit", links: [
    { label: "Créer un compte", href: appUrl("/inscription") },
    { label: "Se connecter", href: appUrl("/connexion") },
    { label: "Intégrations", href: "/integrations" },
    { label: "Nouveautés", href: "/nouveautes" },
  ] },
  { title: "Mohasib", links: [
    { label: "Nous contacter", href: whatsappUrl() },
    { label: "Confidentialité", href: "/confidentialite" },
    { label: "Conditions d’utilisation", href: "/cgu" },
  ] },
];

const columns = [
  { title: "Produit", links: [
    { label: "Assistant Mohasib", href: appUrl("/assistant-mohasib"), external: true },
    { label: "Facturation gratuite", href: invoicingUrl(), external: true },
    { label: "Espace comptable", href: appUrl("/comptable-pro"), external: true },
    { label: "Intégrations", href: "/integrations" },
    { label: "Voir une démo", href: "/demo" },
    { label: "Créer un compte", href: appUrl("/inscription"), external: true },
  ] },
  { title: "Ressources", links: [
    { label: "Documents", href: "/ressources/documents" },
    { label: "Guides", href: "/ressources/guides" },
    { label: "Nouveautés", href: "/nouveautes" },
  ] },
  { title: "Mohasib", links: [
    { label: "Découvrir Mohasib", href: "/" },
    { label: "Roadmap", href: "https://app.notion.com/p/582f8f92c3d142898de0f00e94d26caf?v=3acb4e543c0b81e893fa000c40c51c08", external: true },
    { label: "Nous contacter", href: whatsappUrl(), external: true },
    { label: "WhatsApp", href: whatsappUrl(), external: true },
    { label: "06 70 10 19 52", href: "tel:+212670101952" },
  ] },
  { title: "Informations légales", links: [
    { label: "Conditions d’utilisation", href: "/cgu" },
    { label: "Confidentialité", href: "/confidentialite" },
  ] },
];

const socials = [
  { label: "LinkedIn", href: "https://www.linkedin.com/company/mohasibai/", icon: Linkedin },
  { label: "Instagram", href: "https://www.instagram.com/mohasibai/", icon: Instagram },
  { label: "Facebook", href: "https://www.facebook.com/mohasibai", icon: Facebook },
];

export function HomeFooter() {
  return (
    <footer className="bg-astryx-surface">
      <Grid gap={10} className="mx-auto w-full !grid-cols-1 max-w-6xl px-6 py-16 sm:px-8 md:!grid-cols-12 md:py-24">
        <VStack gap={5} className="items-start md:col-span-5">
          <SidebarLogo compact color="var(--color-workspace-navigation-logo)" href="/" ariaLabel="Mohasib — Accueil" />
          <Text as="p" color="secondary" display="block" className="max-w-sm !leading-relaxed">
            {description}
          </Text>
        </VStack>
        <nav aria-label="Navigation du pied de page" className="md:col-span-7">
          <Grid gap={4} className="!grid-cols-2">
            {homeColumns.map(({ title, links }) => (
              <section key={title}>
                <Heading level={2} color="secondary" weight="medium" className="mb-3 !text-sm">
                  {title}
                </Heading>
                <ul className="m-0 list-none p-0">
                  {links.map(({ label, href }) => (
                    <li key={href}>
                      <Link href={href} className="inline-flex min-h-8 items-center py-1 text-sm font-medium text-astryx-text hover:underline focus-visible:underline md:text-base">
                        {label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </Grid>
        </nav>
      </Grid>
    </footer>
  );
}

export default function PublicFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.main}>
          <div className={styles.brand}>
            <SidebarLogo color="#C8924A" href="/" className={styles.logo} ariaLabel="Mohasib — Accueil" />
            <p className={styles.description}>
              {description}
            </p>
          <div className={styles.socials} aria-label="Réseaux sociaux">
            {socials.map(({ label, href, icon: Icon }) => (
              <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={label}>
                <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
              </a>
            ))}
          </div>
          </div>
          <nav className={styles.columns} aria-label="Navigation du pied de page">
            {columns.map(({ title, links }) => (
              <section key={title} className={styles.group} aria-label={title}>
                <h2>{title}</h2>
                <ul>
                  {links.map((link) => (
                    <li key={link.label}>
                      <Link href={link.href} target={"external" in link ? "_blank" : undefined} rel={"external" in link ? "noopener noreferrer" : undefined}>
                        {link.label}
                        {"external" in link && <ArrowUpRight size={12} aria-label="Nouvel onglet" />}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </nav>
        </div>
        <div className={styles.bottom}>
          <p className={styles.copyright}>Tous droits réservés. Copyright © 2026 Mohasib AI.</p>
        </div>
      </div>
    </footer>
  );
}
