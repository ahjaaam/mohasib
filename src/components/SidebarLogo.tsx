import Link from "next/link";
import { ROUTES } from "@/lib/routes";
import { WORKSPACE_LABELS } from "@/lib/workspace-labels";

type SidebarLogoProps = {
  compact?: boolean;
  color?: string;
  textColor?: string;
  href?: string;
  ariaLabel?: string;
  className?: string;
};

export default function SidebarLogo({
  compact = false,
  color,
  textColor = "#374151",
  href = ROUTES.DASHBOARD,
  ariaLabel = `Mohasib — ${WORKSPACE_LABELS.OVERVIEW}`,
  className = "",
}: SidebarLogoProps) {
  const mark = (
    <span
      aria-hidden="true"
      className="sidebar-brand-mark block h-7 w-7 flex-shrink-0"
      style={{
        backgroundColor: color ?? "#0D1526",
        WebkitMaskImage: "url(/favicon.png)",
        maskImage: "url(/favicon.png)",
        WebkitMaskPosition: "center",
        maskPosition: "center",
        WebkitMaskRepeat: "no-repeat",
        maskRepeat: "no-repeat",
        WebkitMaskSize: "contain",
        maskSize: "contain",
      }}
    />
  );

  if (!compact) {
    return (
      <Link href={href} aria-label={ariaLabel} className={`flex items-center gap-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold ${className}`}>
        {mark}
        <span
          aria-hidden="true"
          className="font-[family-name:var(--font-manrope)] text-[24px] font-light leading-none"
          style={{ color: textColor, letterSpacing: "-0.03em" }}
        >
          Mohasib
        </span>
      </Link>
    );
  }

  return (
    <Link href={href} aria-label={ariaLabel} className={`block focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold ${className}`}>
      {mark}
    </Link>
  );
}
