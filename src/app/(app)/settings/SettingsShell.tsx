"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Heading } from "@astryxdesign/core/Heading";
import { Selector } from "@astryxdesign/core/Selector";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import { Search } from "lucide-react";
import type { WorkspaceSettings } from "@/lib/workspace-settings.server";
import EntrepriseTab from "./EntrepriseTab";
import ProfilTab from "./ProfilTab";
import ApparenceTab from "./ApparenceTab";
import AbonnementTab from "./AbonnementTab";
import MessagesTab from "./MessagesTab";
import TeamTab from "@/components/settings/TeamTab";
import DeadlinesTab from "./DeadlinesTab";
import AccountingEntriesTab from "./AccountingEntriesTab";
import { usePlanEntitlements } from "@/hooks/usePlanEntitlements";
import { usePermissions } from "@/hooks/usePermissions";
import AccessRestricted from "@/components/AccessRestricted";
import { SETTINGS_TABS, settingsTabAllowedOnPlan } from "@/lib/settings-navigation";

const groups = [
  { label: "Espace de travail", tabs: ["entreprise", "equipe", "abonnement"] },
  { label: "Compte", tabs: ["profil", "apparence"] },
  { label: "Fonctionnalités", tabs: ["ecritures", "echeances", "messages"] },
];

function searchKey(value: string) {
  return value.toLocaleLowerCase("fr").normalize("NFD").replace(/\p{Diacritic}/gu, "").trim();
}

interface Props extends Omit<WorkspaceSettings, "company"> {
  company: any;
  popup?: { tab: string; onSelectTab: (tab: string) => void; refresh: () => void };
}

export default function SettingsShell({ userId, accountOwnerId, userEmail, companyId, profile, company, prefs, popup }: Props) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const entitlements = usePlanEntitlements();
  const { can, isOwner } = usePermissions();
  const planAllowsTab = (id: string) => settingsTabAllowedOnPlan(id, entitlements.plan);
  const visibleTabs = SETTINGS_TABS.filter(item => planAllowsTab(item.id) && (item.id !== "equipe" || entitlements.features.multi_users));
  const requestedTab = popup?.tab ?? searchParams.get("tab");
  const tab = visibleTabs.some((item) => item.id === requestedTab) ? requestedTab! : "entreprise";
  const activeTab = SETTINGS_TABS.find(item => item.id === tab);
  const tabAllowedByPlan = planAllowsTab(tab);
  const tabAllowed = tabAllowedByPlan && (isOwner || (!activeTab?.ownerOnly && (!activeTab?.permission || can(...activeTab.permission.split(":") as [string, string]))));

  const profileName = profile.full_name?.trim();
  const query = searchKey(search);
  const filteredTabs = visibleTabs.filter(item =>
    searchKey(item.label).includes(query) ||
    (item.id === "profil" && profileName && searchKey(profileName).includes(query))
  );

  function selectTab(id: string) {
    if (popup) popup.onSelectTab(id);
    else router.push(`/parametres?tab=${id}`);
  }

  return (
    <VStack className={`min-h-0 flex-1 md:flex-row ${popup ? "overflow-hidden" : "gap-4 md:gap-8"}`}>
      <VStack className={`hidden min-h-0 w-60 shrink-0 bg-settings-sidebar md:flex ${popup ? "border-r border-astryx-border" : "self-start rounded-xl border border-astryx-border"}`}>
        <VStack padding={2} className="shrink-0">
          <TextInput label="Rechercher dans les paramètres" isLabelHidden placeholder="Rechercher un paramètre" type="search" size="sm"
            startIcon={Search} value={search} onChange={setSearch} hasClear width="100%"
            controlClassName="border-astryx-border bg-astryx-hover [&>input]:text-xs" />
        </VStack>
        <VStack as="nav" aria-label="Sections des paramètres" gap={5} padding={2} className="min-h-0 overflow-y-auto">
          {groups.map(group => {
            const items = group.tabs.flatMap(id => filteredTabs.filter(item => item.id === id));
            if (!items.length) return null;
            return (
              <VStack key={group.label} gap={0.5}>
                <Text type="supporting" className="px-2 pb-1 font-medium">{group.label}</Text>
                {items.map(item => {
                  const active = item.id === tab;
                  const isProfile = item.id === "profil";
                  const className = `flex min-h-7 items-center gap-2 rounded-md px-2 py-1 text-left text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-workspace-accent ${active ? "bg-settings-sidebar-active text-astryx-text" : "text-astryx-secondary hover:bg-astryx-hover hover:text-astryx-text"}`;
                  const content = (
                    <>
                      {isProfile ? (
                        <Text type="inherit" color="secondary" aria-hidden="true"
                          className="grid size-5 shrink-0 place-items-center rounded-full border border-astryx-border bg-settings-sidebar shadow-sm">
                          {Array.from(profileName || userEmail)[0]?.toLocaleUpperCase("fr") || "?"}
                        </Text>
                      ) : <item.icon className="h-3.5 w-5 shrink-0" aria-hidden="true" />}
                      <Text type="inherit" color="inherit" className="min-w-0 truncate">
                        {isProfile && profileName ? profileName : item.label}
                      </Text>
                    </>
                  );
                  return popup ? (
                    <button key={item.id} type="button" aria-current={active || undefined} className={className} onClick={() => selectTab(item.id)}>{content}</button>
                  ) : (
                    <Link key={item.id} href={`/parametres?tab=${item.id}`} aria-current={active ? "page" : undefined} className={className}>{content}</Link>
                  );
                })}
              </VStack>
            );
          })}
          {filteredTabs.length === 0 && <Text type="supporting" role="status">Aucune rubrique trouvée.</Text>}
        </VStack>
      </VStack>

      <VStack className={`shrink-0 md:hidden ${popup ? "border-b border-astryx-border bg-settings-sidebar py-3 pl-3 pr-14" : ""}`}>
        <Selector label="Rubrique des paramètres" isLabelHidden hasSearch searchPlaceholder="Rechercher…" value={tab} onChange={selectTab} width="100%"
          options={visibleTabs.map(item => ({ value: item.id, label: item.label }))} />
      </VStack>

      <VStack key={tab} as="section" className={`settings-content min-h-0 min-w-0 flex-1 ${popup ? "overflow-y-auto overscroll-contain px-4 py-5 md:px-10 md:py-8" : "max-w-5xl"}`} gap={5}>
        <VStack gap={2}>
          <Heading level={popup ? 2 : 1}>{activeTab?.label ?? "Paramètres"}</Heading>
          {tab === "profil" && (
            <Text as="p" color="secondary">Gérez votre profil et vos informations de connexion.</Text>
          )}
        </VStack>
        {!tabAllowed && (popup
          ? <Text as="p" role="alert">Vous n’avez pas accès à cette rubrique.</Text>
          : <AccessRestricted backHref="/parametres" reason={tabAllowedByPlan ? "permission" : "plan"} />)}
        {tabAllowed && (
          <>
            {tab === "entreprise" && <EntrepriseTab onSaved={popup?.refresh} userId={accountOwnerId} company={company} />}
            {tab === "profil" && <ProfilTab onSaved={popup?.refresh} userId={userId} userEmail={userEmail} profile={profile} />}
            {tab === "apparence" && <ApparenceTab onSaved={popup?.refresh} userId={accountOwnerId} company={company} />}
            {tab === "abonnement" && <AbonnementTab userId={accountOwnerId} userEmail={userEmail} companyId={companyId} company={company} />}
            {tab === "ecritures" && companyId && (
              <AccountingEntriesTab flat onSaved={popup?.refresh} target="company" targetId={companyId} initialSettings={company?.accounting_settings} />
            )}
            {tab === "echeances" && (
              <DeadlinesTab
                onSaved={popup?.refresh}
                userId={accountOwnerId}
                deadlines={prefs.dashboard_deadlines ?? null}
                tvaRegime={company?.tva_regime ?? null}
                tvaAssujetti={company?.tva_assujetti ?? null}
              />
            )}
            {tab === "messages" && <MessagesTab onSaved={popup?.refresh} userId={accountOwnerId} companyId={companyId} company={company} />}
            {tab === "equipe" && entitlements.features.multi_users && <TeamTab flat />}
          </>
        )}
      </VStack>
    </VStack>
  );
}
