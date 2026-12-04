import Link from "next/link";

export default function TransactionsLink() {
  return (
    <Link href="/transactions" className="ui-control workspace-action-outlined inline-flex items-center justify-center whitespace-nowrap rounded-lg">
      Voir les transactions
    </Link>
  );
}
