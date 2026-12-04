import { Landmark, Workflow } from "lucide-react";
import { RiArchiveStackFill, RiArrowLeftRightFill, RiBankCardFill, RiBillFill, RiBook2Fill, RiDownload2Fill, RiDraftFill, RiFileTextFill, RiInbox2Fill, RiSettings3Fill, RiHome4Fill, RiTeamFill } from "react-icons/ri";

/** Shared destination icons used by the sidebar and matching page headers. */
export const NAVIGATION_ICONS = {
  dashboard: RiHome4Fill,
  automations: Workflow,
  purchases: RiInbox2Fill,
  receipts: RiBillFill,
  invoices: RiFileTextFill,
  quotes: RiDraftFill,
  payments: RiBankCardFill,
  bankAccounts: Landmark,
  clients: RiTeamFill,
  transactions: RiArrowLeftRightFill,
  entries: RiBook2Fill,
  exports: RiDownload2Fill,
  archive: RiArchiveStackFill,
  settings: RiSettings3Fill,
} as const;
