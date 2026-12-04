import type { Metadata } from "next";
import { seoMetadata } from "@/lib/seo";

export const metadata: Metadata = seoMetadata({
  title: "Tarifs Mohasib — Gratuit, Essentiel et Business",
  description: "Commencez avec la facturation gratuite, puis choisissez Essentiel à 290 DH TTC par mois ou Business à 690 DH TTC par mois pour organiser et automatiser votre gestion financière.",
  path: "/tarifs",
});

export default function TarifsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
