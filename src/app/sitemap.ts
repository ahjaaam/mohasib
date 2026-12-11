import type { MetadataRoute } from "next";
import { MARKETING_URL } from "@/lib/public-urls";

type StaticRoute = {
  path: string;
  priority: number;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
};

const staticRoutes: StaticRoute[] = [
  { path: "/", priority: 1, changeFrequency: "weekly" },
  { path: "/cgu", priority: 0.3, changeFrequency: "yearly" },
  { path: "/confidentialite", priority: 0.3, changeFrequency: "yearly" },
];

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return staticRoutes.map(({ path, changeFrequency, priority }) => ({
    url: `${MARKETING_URL}${path}`,
    lastModified: now,
    changeFrequency,
    priority,
  }));
}
