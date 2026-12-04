"use client";

import { Link } from "@astryxdesign/core/Link";
import NextLink from "next/link";

export default function DashboardSummaryLink({ href, label }: { href: string; label: string }) {
  return (
    <Link as={NextLink} href={href} type="inherit" color="inherit" hasUnderline>
      {label}
    </Link>
  );
}
