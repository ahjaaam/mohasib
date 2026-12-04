import Link from "next/link";
import Image from "next/image";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PortableText, type PortableTextComponents } from "@portabletext/react";
import PublicNavbar from "@/components/PublicNavbar";
import PublicFooter from "@/components/PublicFooter";
import DocumentShareButtons from "@/components/ressources/DocumentShareButtons";
import { getSlugValue } from "@/lib/blog";
import { getAllUpdates, getUpdateBySlug, updateCategories } from "@/lib/product-updates";
import { appUrl, marketingUrl } from "@/lib/public-urls";
import { urlFor } from "@/lib/sanity";
import { seoMetadata } from "@/lib/seo";

export const revalidate = 60;

const categoryLabels = updateCategories;

const portableTextComponents: PortableTextComponents = {
  block: {
    h2: ({ children }) => <h2 className="mt-10 text-[26px] font-bold leading-tight text-[#0D1526]">{children}</h2>,
    h3: ({ children }) => <h3 className="mt-8 text-[20px] font-bold leading-tight text-[#0D1526]">{children}</h3>,
    normal: ({ children }) => <p className="text-[16px] leading-8 text-[#374151]">{children}</p>,
    blockquote: ({ children }) => <blockquote className="border-l-4 border-[#B58A52] pl-5 text-[16px] italic leading-8 text-[#374151]">{children}</blockquote>,
  },
  list: {
    bullet: ({ children }) => <ul className="ml-5 list-disc space-y-2 text-[16px] leading-8 text-[#374151]">{children}</ul>,
    number: ({ children }) => <ol className="ml-5 list-decimal space-y-2 text-[16px] leading-8 text-[#374151]">{children}</ol>,
  },
  types: {
    image: ({ value }) => {
      if (!value?.asset) return null;
      return (
        <figure className="my-8">
          <Image src={urlFor(value).width(1100).fit("max").url()} alt={value.alt || ""} width={1100} height={730} unoptimized className="h-auto w-full rounded-2xl" />
        </figure>
      );
    },
    callout: ({ value }) => (
      <div className={`my-6 rounded-2xl border p-5 text-[14px] leading-7 ${
        value?.type === "warning"
          ? "border-[#F59E0B]/25 bg-[#FFFBEB] text-[#92400E]"
          : value?.type === "tip"
            ? "border-[#10B981]/25 bg-[#ECFDF5] text-[#065F46]"
            : "border-[#3B82F6]/25 bg-[#EFF6FF] text-[#1E40AF]"
      }`}>
        {value?.text}
      </div>
    ),
  },
  marks: {
    link: ({ children, value }) => {
      const href = value?.href || "#";
      return <a href={href} className="font-semibold text-[#B58A52] underline">{children}</a>;
    },
  },
};

export async function generateStaticParams() {
  const posts = await getAllUpdates();
  return posts.map((post) => ({ slug: getSlugValue(post.slug) })).filter((item) => item.slug);
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const post = await getUpdateBySlug(slug);

  if (!post) {
    return seoMetadata({
      title: "Nouveauté introuvable | Mohasib AI",
      description: "Cette nouveauté Mohasib AI est introuvable.",
      path: `/nouveautes/${encodeURIComponent(slug)}`,
      noIndex: true,
    });
  }

  const resolvedSlug = getSlugValue(post.slug) ?? slug;
  const image = post.coverImage ? urlFor(post.coverImage).width(1200).height(630).fit("crop").url() : "/og-image-2026.png";

  return seoMetadata({
    title: post.seoTitle || `${post.title} | Mohasib AI`,
    description: post.seoDescription || post.excerpt || "Actualités et mises à jour du produit Mohasib AI.",
    path: `/nouveautes/${encodeURIComponent(resolvedSlug)}`,
    type: "article",
    image,
  });
}

function formatReadTime(readTime?: number | string) {
  if (!readTime) return "5 min de lecture";
  if (typeof readTime === "number") return `${readTime} min de lecture`;
  return readTime.includes("lecture") ? readTime : `${readTime} min de lecture`;
}

function formatDate(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Casablanca" });
}

export default async function ArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const post = await getUpdateBySlug(slug);
  if (!post) notFound();

  const category = post.category || "annonce";
  const coverImageUrl = post.coverImage ? urlFor(post.coverImage).width(1200).height(560).fit("crop").url() : null;
  const articleUrl = marketingUrl(`/nouveautes/${encodeURIComponent(getSlugValue(post.slug) ?? slug)}`);
  const articleJsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    description: post.seoDescription || post.excerpt,
    image: coverImageUrl ? [coverImageUrl] : [marketingUrl("/og-image.png")],
    datePublished: post.publishedAt,
    dateModified: post.publishedAt,
    author: {
      "@type": "Organization",
      name: "Mohasib AI",
      url: marketingUrl("/"),
    },
    publisher: {
      "@type": "Organization",
      name: "Mohasib AI",
      logo: {
        "@type": "ImageObject",
        url: marketingUrl("/logo2.png"),
      },
    },
    mainEntityOfPage: articleUrl,
    inLanguage: "fr-MA",
  };

  return (
    <main className="public-site ressources-page">
      <PublicNavbar />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd).replace(/</g, "\\u003c") }}
      />
      <article className="mx-auto max-w-3xl px-6 py-10">
        <Link href="/nouveautes" className="text-[13px] font-semibold text-[#B58A52]">← Toutes les nouveautés</Link>
        <div className="mt-8">
          <span className="inline-flex rounded-full bg-[#B58A52]/10 px-3 py-1 text-[12px] font-semibold text-[#B58A52]">
            {categoryLabels[category] || category}
          </span>
          <h1 className="mt-5 font-serif text-[38px] leading-tight text-[#0D1526] md:text-[52px]">{post.title}</h1>
          <p className="mt-4 text-[13px] text-[#6B7280]">
            {formatDate(post.publishedAt)} · {formatReadTime(post.readTime)} · Équipe Mohasib
          </p>
          <DocumentShareButtons title={post.title} url={articleUrl} description="nouveauté Mohasib AI" />
        </div>

        {coverImageUrl && <Image src={coverImageUrl} alt="" width={1200} height={560} unoptimized className="mt-8 h-auto w-full rounded-2xl object-cover" />}

        <div className="my-8 h-px bg-[rgba(13,21,38,0.12)]" />

        <div className="space-y-6">
          {post.body?.length ? <PortableText value={post.body} components={portableTextComponents} /> : (
            <p className="text-[16px] leading-8 text-[#374151]">{post.excerpt}</p>
          )}
        </div>

        <div className="mt-12 rounded-2xl bg-[#0D1526] p-7 text-white">
          <h2 className="text-[22px] font-bold">Transformez vos documents en opérations prêtes à contrôler</h2>
          <p className="mt-3 max-w-2xl text-[14px] leading-7 text-white/65">
            Centralisez vos factures et paiements, préparez vos écritures et gardez une vue claire sur les prochaines actions.
          </p>
          <Link
            href={appUrl("/inscription")}
            className="mt-6 inline-flex rounded-lg bg-[#B58A52] px-5 py-3 text-[13px] font-bold text-white transition hover:bg-[#253047]"
          >
            Découvrir Mohasib →
          </Link>
        </div>
      </article>
      <PublicFooter />
    </main>
  );
}
