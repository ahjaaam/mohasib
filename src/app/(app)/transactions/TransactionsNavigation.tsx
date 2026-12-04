import Link from "next/link";
import { ROUTES } from "@/lib/routes";

export default function TransactionsNavigation({ active, dossierId, month = "all", year = "all", currency = "MAD", account, statement }: {
  active: "list" | "statements" | "reconciliation";
  account?: string;
  statement?: string | null;
  dossierId?: string | null;
  month?: string;
  year?: string;
  currency?: string;
}) {
  if (active === "statements") return null;

  const base = dossierId ? `/comptable-pro/dossiers/${dossierId}/transactions` : ROUTES.TRANSACTIONS;
  const query = new URLSearchParams({ month, year, currency });
  if (statement) query.set("statement", statement);
  else if (account && !dossierId) query.set("account", account);
  const items = [
    ...(!dossierId ? [{ key: "statements", label: "Relevés bancaires", href: base }] : []),
    ...(dossierId || statement ? [
      { key: "list", label: dossierId ? "Transactions" : "Mouvements du relevé", href: `${base}?${query}&view=list` },
    ] : []),
    ...(!dossierId && statement ? [
      { key: "reconciliation", label: "Rapprochement", href: `${base}?${query}&view=reconciliation` },
    ] : []),
  ];
  return (
    <nav aria-label="Pages Banque" className="tabs mb-5 overflow-x-auto">
      {items.map(item => (
        <Link key={item.key} href={item.href} aria-current={active === item.key ? "page" : undefined} className={`tab flex flex-shrink-0 items-center whitespace-nowrap focus-visible:outline focus-visible:outline-2 focus-visible:outline-gold ${active === item.key ? "active" : ""}`}>{item.label}</Link>
      ))}
    </nav>
  );
}
