import type { MetadataRoute } from "next";
import { getAllPosts, getSlugValue } from "@/lib/blog";
import { getAllUpdates } from "@/lib/product-updates";
import { getAllGuides } from "@/lib/guides";
import { MARKETING_URL } from "@/lib/public-urls";
import { businessSegments } from "@/lib/segments";
import { allSolutions, solutionPath } from "@/lib/solutions";

type StaticRoute = {
  path: string;
  priority: number;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
};

const staticRoutes: StaticRoute[] = [
  { path: "/demo", priority: 0.6, changeFrequency: "monthly" },
  { path: "/", priority: 1, changeFrequency: "weekly" },
  { path: "/ressources", priority: 0.8, changeFrequency: "weekly" },
  { path: "/nouveautes", priority: 0.8, changeFrequency: "weekly" },
  { path: "/integrations", priority: 0.8, changeFrequency: "monthly" },
  ...[...allSolutions, ...businessSegments].map(({ slug }) => ({ path: solutionPath(slug), priority: 0.7, changeFrequency: "monthly" as const })),
  { path: "/ressources/documents", priority: 0.85, changeFrequency: "weekly" },
  { path: "/cgu", priority: 0.3, changeFrequency: "yearly" },
  { path: "/confidentialite", priority: 0.3, changeFrequency: "yearly" },
];

function url(path: string) {
  return `${MARKETING_URL}${path}`;
}

function toValidDate(value: string | undefined): Date | undefined {
  if (!value) return undefined;

  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const [posts, documents, updates] = await Promise.all([getAllPosts(), getAllGuides(), getAllUpdates()]);

  const staticEntries = staticRoutes.map((route) => ({
    url: url(route.path),
    lastModified: now,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));

  const blogEntries = posts
    .map((post) => {
      const slug = getSlugValue(post.slug);
      if (!slug) return null;
      return {
        url: url(`/ressources/blog/${encodeURIComponent(slug)}`),
        lastModified: toValidDate(post.publishedAt),
        changeFrequency: "monthly" as const,
        priority: 0.75,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  const documentEntries = documents
    .map((document) => {
      const slug = typeof document.slug === "string" ? document.slug : document.slug?.current;
      if (!slug) return null;
      return {
        url: url(`/ressources/documents/${encodeURIComponent(slug)}`),
        lastModified: toValidDate(document.publishedAt),
        changeFrequency: "monthly" as const,
        priority: 0.8,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

  return [...staticEntries, ...blogEntries, ...documentEntries, ...updates.map((update) => ({
    url: url(`/nouveautes/${encodeURIComponent(getSlugValue(update.slug)!)}`),
    lastModified: toValidDate(update.publishedAt),
    changeFrequency: "monthly" as const,
    priority: 0.75,
  }))];
}
