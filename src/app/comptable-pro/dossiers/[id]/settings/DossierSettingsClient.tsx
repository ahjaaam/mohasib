"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";
import ProfilTab from "@/app/(app)/settings/ProfilTab";
import IntegrationsTab from "@/app/(app)/settings/IntegrationsTab";
import InvoiceItemsTab from "@/app/(app)/settings/InvoiceItemsTab";
import AccountingEntriesTab from "@/app/(app)/settings/AccountingEntriesTab";
import {
  CLIENT_DOSSIER_SETTINGS_TABS,
  DOSSIER_SETTINGS_TABS,
} from "@/lib/settings-navigation";
import DossierInvoiceSettingsTab from "./DossierInvoiceSettingsTab";
import EditDossierForm from "../edit/EditDossierForm";

interface Props {
  dossierId: string;
  dossierName: string;
  userId: string;
  ownerId: string;
  userEmail: string;
  profile: any;
  mailbox: any;
  invoiceBranding: any;
  accountingSettings: unknown;
  isClientPortal: boolean;
}

export default function DossierSettingsClient({
  dossierId,
  dossierName,
  userId,
  ownerId,
  userEmail,
  profile,
  mailbox,
  invoiceBranding,
  accountingSettings,
  isClientPortal,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tabs = isClientPortal ? CLIENT_DOSSIER_SETTINGS_TABS : DOSSIER_SETTINGS_TABS;
  const requestedTab = searchParams.get("tab") === "mailbox"
    ? "integrations"
    : searchParams.get("tab");
  const tab = tabs.some((item) => item.id === requestedTab)
    ? requestedTab!
    : isClientPortal ? "profil" : "dossier";

  function selectTab(nextTab: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", nextTab);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  return (
    <>
      <div className="mb-5 flex items-center gap-2.5">
        <div
          className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl"
          style={{ background: "rgb(var(--color-brand-accent-rgb) / 0.12)" }}
        >
          <NAVIGATION_ICONS.settings size={18} className="text-workspace-accent" />
        </div>
        <div>
          <h1 className="text-[18px] font-bold leading-none text-[#1A1A2E]">Paramètres</h1>
          <p className="mt-0.5 text-[11px] text-[#9CA3AF]">
            {isClientPortal
              ? `Gérez votre profil et les préférences de ${dossierName}`
              : `Ces paramètres s’appliquent uniquement au dossier ${dossierName}`}
          </p>
        </div>
      </div>

      <div className="flex flex-col items-start gap-5 md:flex-row md:gap-6">
        <nav className="flex w-full flex-shrink-0 flex-col gap-1 rounded-[8px] border border-black/[0.06] bg-[#F3F4F6] p-2 md:w-[216px]" aria-label="Sections des paramètres">
          {tabs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              aria-current={tab === item.id ? "page" : undefined}
              className={`flex min-h-10 items-center gap-2.5 !rounded-[8px] border px-3 py-2.5 text-left text-[13px] font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold ${
                tab === item.id
                  ? "border-black/[0.10] bg-white text-[#1A1A2E]"
                  : "border-transparent text-[#525866] hover:border-black/[0.08] hover:bg-white/70 hover:text-[#1A1A2E]"
              }`}
            >
              <item.icon size={15} className={`flex-shrink-0 ${tab === item.id ? "text-[#525866]" : "text-[#8B929D]"}`} aria-hidden="true" />
              {item.label}
            </button>
          ))}
        </nav>

        <div className="settings-content w-full min-w-0 max-w-[900px] flex-1">
          {tab === "profil" && isClientPortal && (
            <ProfilTab userId={userId} userEmail={userEmail} profile={profile} />
          )}

          {tab === "dossier" && !isClientPortal && (
            <EditDossierForm embedded />
          )}

          {tab === "facturation" && (
            <DossierInvoiceSettingsTab dossierId={dossierId} dossier={invoiceBranding} />
          )}

          {tab === "articles" && (
            <InvoiceItemsTab userId={ownerId} dossierId={dossierId} />
          )}

          {tab === "ecritures" && !isClientPortal && (
            <AccountingEntriesTab
              target="dossier"
              targetId={dossierId}
              initialSettings={accountingSettings}
            />
          )}

          {tab === "integrations" && isClientPortal && (
            <IntegrationsTab company={mailbox} dossierId={dossierId} />
          )}
        </div>
      </div>
    </>
  );
}
