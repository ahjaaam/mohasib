import type { Metadata } from "next";
import { ArrowUpRight } from "lucide-react";
import PublicNavbar from "@/components/PublicNavbar";
import PublicFooter from "@/components/PublicFooter";
import { getAllUpdates, formatUpdateDate } from "@/lib/product-updates";
import { getSlugValue } from "@/lib/blog";
import { urlFor } from "@/lib/sanity";
import { seoMetadata } from "@/lib/seo";
import UpdatesFeed from "./UpdatesFeed";
import styles from "./nouveautes.module.css";

export const revalidate = 60;
export const metadata: Metadata = seoMetadata({
  title: "Nouveautés — Actualités et mises à jour | Mohasib AI",
  description: "Découvrez les nouvelles fonctionnalités, les améliorations et les dernières actualités de Mohasib. Toutes les évolutions du produit, au même endroit.",
  path: "/nouveautes",
});

export default async function NouveautesPage() {
  const updates = await getAllUpdates();
  const items = updates.map((update) => ({
    id: update._id,
    title: update.title,
    slug: getSlugValue(update.slug)!,
    category: update.category || "annonce",
    excerpt: update.excerpt,
    publishedAt: update.publishedAt,
    date: formatUpdateDate(update.publishedAt),
    image: update.coverImage ? urlFor(update.coverImage).width(1100).height(560).fit("crop").url() : null,
  }));

  return (
    <main className={`public-site ${styles.page}`}>
      <PublicNavbar />
      <header className={styles.hero}>
        <div className={styles.eyebrow}><span /> Le fil des mises à jour</div>
        <h1>Nouveautés<span>.</span></h1>
        <p>Mohasib évolue avec vous.<br />Retrouvez ici les nouvelles fonctionnalités, les améliorations et les actualités du produit.</p>
        <a className={styles.roadmap} href="https://app.notion.com/p/582f8f92c3d142898de0f00e94d26caf?v=3acb4e543c0b81e893fa000c40c51c08" target="_blank" rel="noopener noreferrer">
          Voir la roadmap <ArrowUpRight size={15} aria-hidden="true" />
        </a>
      </header>
      <UpdatesFeed updates={items} />
      <PublicFooter />
    </main>
  );
}
