"use client";

import { whatsappUrl } from "@/lib/public-urls";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Radio } from "lucide-react";
import styles from "./nouveautes.module.css";

type UpdateItem = {
  id: string;
  title: string;
  slug: string;
  category: string;
  excerpt?: string;
  publishedAt?: string;
  date: string;
  image: string | null;
};
const categories = [
  { value: "all", label: "Tout" },
  { value: "nouveaute", label: "Nouvelles fonctionnalités" },
  { value: "amelioration", label: "Améliorations" },
  { value: "correctif", label: "Correctifs" },
  { value: "annonce", label: "Annonces" },
];

export default function UpdatesFeed({ updates }: { updates: UpdateItem[] }) {
  const [category, setCategory] = useState("all");
  const visible = category === "all" ? updates : updates.filter((update) => update.category === category);

  return (
    <section className={styles.feed} aria-label="Mises à jour du produit">
      <div className={styles.filters} role="group" aria-label="Filtrer les nouveautés">
        {categories.map(({ value, label }) => (
          <button key={value} type="button" aria-pressed={category === value} onClick={() => setCategory(value)}>{label}</button>
        ))}
      </div>
      <div aria-live="polite" aria-atomic="true" className={styles.count}>
        {visible.length > 0 ? `${visible.length} mise${visible.length > 1 ? "s" : ""} à jour` : ""}
      </div>
      {visible.length ? (
        <div className={styles.timeline}>
          {visible.map((update) => (
            <article key={update.id} className={styles.entry}>
              <div className={styles.date}><span className={styles.dot} /><time dateTime={update.publishedAt}>{update.date}</time></div>
              <Link href={`/nouveautes/${encodeURIComponent(update.slug)}`} className={styles.card}>
                <div className={styles.cardBody}>
                  <span className={styles.badge} data-category={update.category}>{categories.find((item) => item.value === update.category)?.label || "Annonce"}</span>
                  <h2>{update.title}</h2>
                  {update.excerpt && <p>{update.excerpt}</p>}
                  <span className={styles.readMore}>Découvrir la mise à jour <ArrowRight size={16} aria-hidden="true" /></span>
                </div>
                {/* Sanity provides already-sized CDN images. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {update.image && <img src={update.image} alt="" width={1100} height={560} loading="lazy" className={styles.cover} />}
              </Link>
            </article>
          ))}
        </div>
      ) : (
        <div className={styles.empty}>
          <div className={styles.emptyIcon}><Radio size={26} strokeWidth={1.5} aria-hidden="true" /></div>
          <h2>{updates.length ? "Pas encore de mise à jour dans cette catégorie" : "Les prochaines nouveautés arrivent ici"}</h2>
          <p>{updates.length ? "Explorez les autres catégories pour découvrir les dernières évolutions de Mohasib." : "Nouvelles fonctionnalités, améliorations et annonces : suivez les évolutions de Mohasib sur cette page."}</p>
          {updates.length > 0 && <button type="button" onClick={() => setCategory("all")}>Voir toutes les nouveautés <ArrowRight size={15} aria-hidden="true" /></button>}
        </div>
      )}
      <aside className={styles.feedback}>
        <div><h2>Une idée pour la suite ?</h2><p>Vos retours nous aident à faire évoluer Mohasib.</p></div>
        <Link href={whatsappUrl()}>Partager une idée <ArrowRight size={16} aria-hidden="true" /></Link>
      </aside>
    </section>
  );
}
