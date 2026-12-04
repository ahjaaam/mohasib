import type { ReactNode } from "react";
import Link from "next/link";
import { Package } from "lucide-react";
import { HStack } from "@astryxdesign/core/Layout";
import PageHeader from "@/components/PageHeader";

const views = [
  { id: "articles", label: "Articles", href: "/stocks" },
  { id: "movements", label: "Mouvements", href: "/stocks/mouvements" },
] as const;

export default function StocksLayout({ view, hasStock = true, children }: {
  view: (typeof views)[number]["id"];
  hasStock?: boolean;
  children: ReactNode;
}) {
  return (
    <>
      <PageHeader title={hasStock ? "Stocks" : "Articles & prestations"} icon={<Package size={18} aria-hidden="true" />}
        subtitle={hasStock && view === "articles" ? "Gérez le catalogue et les quantités disponibles"
          : view === "movements" ? "Consultez les entrées, sorties et inventaires" : undefined} />
      {hasStock && <HStack as="nav" aria-label="Stocks" className="tabs">
        {views.map(({ id, href, label }) => (
          <Link key={id} href={href} className={id === view ? "tab active" : "tab"}
            aria-current={id === view ? "page" : undefined}>{label}</Link>
        ))}
      </HStack>}
      {children}
    </>
  );
}
