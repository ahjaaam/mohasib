import type { IconBaseProps, IconType } from "react-icons";
import * as Outline from "@heroicons/react/24/outline";
import * as Solid from "@heroicons/react/24/solid";

/** Keep both native variants available so CSS can switch on parent hover/selection. */
function pair(outline: typeof Outline.HomeIcon, solid: typeof Solid.HomeIcon): IconType {
  const OutlineIcon = outline;
  const SolidIcon = solid;
  return function SidebarIcon({ size = "1em", ...props }: IconBaseProps) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" {...props}>
        <OutlineIcon className="sidebar-icon-outline" width="100%" height="100%" aria-hidden="true" />
        <SolidIcon className="sidebar-icon-solid" width="100%" height="100%" aria-hidden="true" />
      </svg>
    );
  };
}

export const SIDEBAR_ICONS = {
  dashboard: pair(Outline.HomeIcon, Solid.HomeIcon),
  purchases: pair(Outline.ShoppingBagIcon, Solid.ShoppingBagIcon),
  receipts: pair(Outline.ReceiptPercentIcon, Solid.ReceiptPercentIcon),
  invoices: pair(Outline.DocumentTextIcon, Solid.DocumentTextIcon),
  quotes: pair(Outline.PencilSquareIcon, Solid.PencilSquareIcon),
  payments: pair(Outline.CreditCardIcon, Solid.CreditCardIcon),
  bankAccounts: pair(Outline.BuildingLibraryIcon, Solid.BuildingLibraryIcon),
  clients: pair(Outline.UsersIcon, Solid.UsersIcon),
  transactions: pair(Outline.ArrowsRightLeftIcon, Solid.ArrowsRightLeftIcon),
  entries: pair(Outline.BookOpenIcon, Solid.BookOpenIcon),
  exports: pair(Outline.ArrowDownTrayIcon, Solid.ArrowDownTrayIcon),
  archive: pair(Outline.ArchiveBoxIcon, Solid.ArchiveBoxIcon),
  settings: pair(Outline.Cog6ToothIcon, Solid.Cog6ToothIcon),
  calendar: pair(Outline.CalendarDaysIcon, Solid.CalendarDaysIcon),
  stocks: pair(Outline.CubeIcon, Solid.CubeIcon),
  accounting: pair(Outline.WalletIcon, Solid.WalletIcon),
  sales: pair(Outline.BriefcaseIcon, Solid.BriefcaseIcon),
  projects: pair(Outline.FolderIcon, Solid.FolderIcon),
  people: pair(Outline.UserGroupIcon, Solid.UserGroupIcon),
} as const;
