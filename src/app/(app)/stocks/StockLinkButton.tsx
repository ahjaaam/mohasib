"use client";

import Link from "next/link";

export default function StockLinkButton({ href, label, current }: {
  href: string;
  label: string;
  current?: boolean;
}) {
  return (
    <Link href={href} aria-current={current ? "page" : undefined}
      className={`${current ? "workspace-action-filled" : "workspace-action-outlined"} inline-flex items-center justify-center rounded-lg`}>
      {label}
    </Link>
  );
}
