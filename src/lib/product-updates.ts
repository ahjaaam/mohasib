import { cache } from "react";
import { client, hasSanityConfig } from "./sanity";
import type { BlogPost } from "./blog";

export type ProductUpdate = BlogPost;

export const updateCategories: Record<string, string> = {
  nouveaute: "Nouvelle fonctionnalité",
  amelioration: "Amélioration",
  correctif: "Correctif",
  annonce: "Annonce",
};

const publishedFilter = '_type == "productUpdate" && defined(slug.current) && defined(publishedAt) && dateTime(publishedAt) <= dateTime(now())';

export const getAllUpdates = cache(async (): Promise<ProductUpdate[]> => {
  if (!hasSanityConfig) return [];
  return client.fetch<ProductUpdate[]>(`*[${publishedFilter}] | order(publishedAt desc) {
    _id, title, slug, category, excerpt, coverImage, readTime, publishedAt
  }`);
});

export const getUpdateBySlug = cache(async (slug: string): Promise<ProductUpdate | null> => {
  if (!hasSanityConfig) return null;
  return client.fetch<ProductUpdate | null>(`*[${publishedFilter} && slug.current == $slug][0] {
    _id, title, slug, category, excerpt, coverImage, readTime, publishedAt, body, seoTitle, seoDescription
  }`, { slug });
});

export function formatUpdateDate(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("fr-FR", {
    day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Casablanca",
  });
}
