"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Icon as AstryxIcon } from "@astryxdesign/core/Icon";
import { VStack } from "@astryxdesign/core/VStack";
import { createClient } from "@/lib/supabase/client";
import { ChevronDown, Lock } from "lucide-react";
import { useSidebarCollapsed } from "@/hooks/useSidebarCollapsed";
import type { IconType } from "react-icons";
import { SIDEBAR_ICONS as NAVIGATION_ICONS } from "@/lib/sidebar-icons";
import { usePermissions } from "@/hooks/usePermissions";
import AccessRestricted from "@/components/AccessRestricted";
import PermissionBoundary from "@/components/PermissionBoundary";
import { featureForPath, isFreePlan, isRouteAvailableForPlan, type PlanEntitlements, type PlanFeature } from "@/lib/plan-features";
import { TRIAL_LIMITS } from "@/lib/trial-limits";
import TrialLimitModal from "@/components/TrialLimitModal";
import { PlanEntitlementsProvider } from "@/hooks/usePlanEntitlements";
import { AccountOwnerProvider } from "@/hooks/useAccountOwner";
import AppTopBar from "@/components/AppTopBar";
import SidebarLogo from "@/components/SidebarLogo";
import SidebarChatLauncher from "@/components/SidebarChatLauncher";
import SidebarToggle from "@/components/SidebarToggle";
import SidebarItemTooltip from "@/components/SidebarItemTooltip";
import SettingsPopupProvider from "@/components/SettingsPopupProvider";
import type { WorkspaceSettings } from "@/lib/workspace-settings.server";
import MobileNavigation from "@/components/MobileNavigation";
import WorkspacePageSurface from "@/components/WorkspacePageSurface";
import { WORKSPACE_INTEGRATIONS_PATH } from "@/lib/workspace-integrations";
import {
  WorkspaceModulePreview, WorkspaceModuleRail, WorkspaceModuleSections,
  currentWorkspaceLink, workspaceLinks, workspaceModules, workspaceSectionIsCurrent,
  type WorkspaceModule, type WorkspaceSection,
} from "@/components/WorkspaceModules";
import { ROUTES } from "@/lib/routes";
import { NAVIGATION_ICONS as WORKSPACE_ICONS } from "@/lib/navigation-icons";
import { WORKSPACE_LABELS } from "@/lib/workspace-labels";

const HIDDEN_SIDEBAR_MODULES = new Set(["purchases", "sales", "stocks", "projects"]);
const HIDDEN_SIDEBAR_LINKS = new Set([
  ROUTES.INBOX,
  `${ROUTES.INBOX}?view=pending`,
  ROUTES.VENTES,
  "/stocks",
  ROUTES.PROJECTS,
]);

const NAV_MAIN: Array<{ href: string; icon: IconType; label: string; key: string; permission: string; feature?: PlanFeature }> = [
  { href: ROUTES.DASHBOARD, icon: NAVIGATION_ICONS.dashboard, label: WORKSPACE_LABELS.OVERVIEW, key: "dashboard", permission: "report:read" },
  { href: ROUTES.CALENDRIER, icon: NAVIGATION_ICONS.calendar, label: "Calendrier", key: "calendar", permission: "accounting:read" },
  { href: "/factures", icon: NAVIGATION_ICONS.invoices, label: "Factures", key: "invoices", permission: "invoice:read" },
  { href: ROUTES.PROJECTS, icon: NAVIGATION_ICONS.projects, label: WORKSPACE_LABELS.PROJECTS, key: "projects", permission: "invoice:read" },
  { href: "/stocks", icon: NAVIGATION_ICONS.stocks, label: "Stocks", key: "stocks", permission: "invoice:read" },
  { href: "/achats", icon: NAVIGATION_ICONS.purchases, label: "Achats", key: "inbox", permission: "document:read" },
  { href: "/notes-de-frais", icon: NAVIGATION_ICONS.receipts, label: "Notes de frais", key: "receipts", permission: "document:read" },
  { href: ROUTES.RECOUVREMENT, icon: NAVIGATION_ICONS.payments, label: "Recouvrement", key: "recouvrement", permission: "invoice:read" },
  { href: ROUTES.A_PAYER, icon: NAVIGATION_ICONS.payments, label: "À payer", key: "a-payer", permission: "invoice:read" },
  { href: ROUTES.ANALYSE, icon: NAVIGATION_ICONS.transactions, label: "Analyse", key: "analyse", permission: "accounting:read" },
  { href: "/clients", icon: NAVIGATION_ICONS.clients, label: WORKSPACE_LABELS.CLIENTS, key: "clients", permission: "invoice:read" },
  { href: "/transactions", icon: NAVIGATION_ICONS.transactions, label: "Transactions", key: "transactions", permission: "accounting:read" },
  { href: ROUTES.BANK_ACCOUNTS, icon: NAVIGATION_ICONS.bankAccounts, label: WORKSPACE_LABELS.BANK_ACCOUNTS, key: "bank-accounts", permission: "accounting:read" },
  { href: ROUTES.ETATS_FINANCIERS, icon: NAVIGATION_ICONS.entries, label: WORKSPACE_LABELS.FINANCIAL_STATEMENTS, key: "etats-financiers", permission: "accounting:read" },
  { href: ROUTES.PCGE, icon: NAVIGATION_ICONS.entries, label: "PCGE", key: "pcge", permission: "accounting:read" },
  { href: ROUTES.ECRITURES_AUTOMATIQUES, icon: NAVIGATION_ICONS.entries, label: "Écritures automatiques", key: "ecritures", permission: "accounting:read" },
  { href: "/archive", icon: NAVIGATION_ICONS.archive, label: "Archive", key: "archive", permission: "document:read" },
];

const EXPORT_NAV_ITEM = { href: "/exports", icon: NAVIGATION_ICONS.exports, label: "Exports", key: "export", permission: "report:export", feature: "export_fiduciaire" as PlanFeature };

const ALL_NAV = [
  ...NAV_MAIN,
  { href: ROUTES.PAIE, icon: NAVIGATION_ICONS.people, label: "Paie", key: "paie" },
  { href: ROUTES.AUTOMATISATIONS, icon: WORKSPACE_ICONS.automations, label: WORKSPACE_LABELS.AUTOMATISATIONS, key: "automatisations" },
  { href: ROUTES.CONTACTS, icon: NAVIGATION_ICONS.clients, label: WORKSPACE_LABELS.CONTACTS, key: "contacts" },
  { href: ROUTES.VENTES, icon: NAVIGATION_ICONS.invoices, label: "Aperçu des ventes", key: "ventes", permission: "invoice:read" },
  EXPORT_NAV_ITEM,
  { href: ROUTES.PARAMETRES, icon: NAVIGATION_ICONS.settings, label: WORKSPACE_LABELS.SETTINGS, key: "settings", permission: "settings:update" },
];

interface Props {
  children: React.ReactNode;
  userId?: string | null;
  ownerId: string;
  userEmail?: string | null;
  userName?: string | null;
  userCompany?: string | null;
  cabinetCompanies?: Array<{ id: string; name: string }>;
  userAvatar?: string | null;
  isFiduciaire?: boolean;
  permissions?: string[] | null;
  roleLabel?: string | null;
  accessScope?: string | null;
  accountState?: {
    subscription_status?: string | null;
    subscription_ends_at?: string | null;
    trial_ends_at?: string | null;
    is_suspended?: boolean | null;
    suspended_reason?: string | null;
    trial_invoices_used?: number | null;
    trial_ocr_used?: number | null;
    trial_documents_used?: number | null;
    trial_bank_statements_used?: number | null;
    trial_employees_used?: number | null;
    trial_tva_declarations_used?: number | null;
    trial_dossiers_used?: number | null;
    trial_clients_used?: number | null;
    trial_transactions_used?: number | null;
    trial_accounting_entries_used?: number | null;
  } | null;
  entitlements: PlanEntitlements;
  guestMode?: boolean;
  initialSettings?: WorkspaceSettings;
}

export default function AppShell({ children, userId, ownerId, userEmail, userName, userCompany, cabinetCompanies = [], isFiduciaire, permissions = null, roleLabel, accessScope, accountState, entitlements, guestMode = false, initialSettings }: Props) {
  const { collapsed: sidebarCollapsed, toggleCollapsed: toggleSidebarCollapsed } = useSidebarCollapsed();
  const [referenceTime] = useState(() => Date.now());
  const [assistantTopBarVisible, setAssistantTopBarVisible] = useState(false);
  const [modulePanelCollapsed, setModulePanelCollapsed] = useState(false);
  const [modulePreview, setModulePreview] = useState<{
    page: string;
    moduleId: string;
    section: WorkspaceSection;
  } | null>(null);
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const page = `${pathname}?${searchParams.toString()}`;
  if (modulePreview && modulePreview.page !== page) setModulePreview(null);
  const router = useRouter();
  const supabase = createClient();
  const { can } = usePermissions(permissions);
  const effectivePathname = guestMode
    ? pathname === "/" || pathname.startsWith("/facturation/factures") || pathname.startsWith("/facturation/devis") || pathname.startsWith("/facturation/avoirs") || pathname.startsWith("/facturation/creer") || pathname.startsWith("/devis") || pathname.startsWith("/avoirs")
      ? "/factures"
      : pathname.startsWith("/facturation/clients")
        ? "/clients"
        : pathname.startsWith("/facturation/articles") || pathname.startsWith("/articles")
          ? "/parametres"
          : pathname
    : pathname;
  const allowed = (permission?: string) => !permission || can(...permission.split(":") as [string, string]);
  const canReadContacts = !guestMode && (allowed("invoice:read") || allowed("document:read"));
  const canManageIntegrations = !guestMode && userId === ownerId && allowed("settings:update");
  const entitled = (feature?: PlanFeature) => !feature || entitlements.features[feature];
  const currentNav = ALL_NAV.find(item => effectivePathname === item.href || effectivePathname.startsWith(`${item.href}/`));
  const currentFeature = featureForPath(effectivePathname) ?? (currentNav && "feature" in currentNav ? currentNav.feature : undefined);
  const routePermission = /^\/factures\/(?:nouvelle|devis\/nouveau|avoirs\/nouveau)$/.test(effectivePathname) || /^\/factures\/[^/]+\/modifier$/.test(effectivePathname)
    ? "invoice:create"
    : currentNav && "permission" in currentNav ? currentNav.permission : undefined;
  const permissionAllowed = effectivePathname.startsWith("/parametres")
    ? allowed("settings:update") || allowed("settings:manage_team")
    : effectivePathname === WORKSPACE_INTEGRATIONS_PATH ? canManageIntegrations
    : effectivePathname === ROUTES.CONTACTS ? canReadContacts : allowed(routePermission);
  const featureAllowed = entitled(currentFeature);
  const routeAvailable = isRouteAvailableForPlan(entitlements.plan, effectivePathname);
  const pageAllowed = permissionAllowed && featureAllowed && routeAvailable;
  const freePlan = isFreePlan(entitlements.plan);
  const showModuleNavigation = !freePlan && !guestMode && !accountState?.is_suspended;
  const modulePathname = effectivePathname === "/factures" && searchParams.get("mode") === "devis"
    ? "/devis"
    : effectivePathname;
  const businessWorkspaceLabel = userCompany?.trim() || "Mon entreprise";
  const visibleOnPlan = (href: string) => isRouteAvailableForPlan(entitlements.plan, href);
  const topBarItems = ALL_NAV
    .filter((item: any) => !item.soon && visibleOnPlan(item.href) && allowed(item.permission) && entitled(item.feature)
      && (item.href !== ROUTES.CONTACTS || canReadContacts)
      && (item.href !== ROUTES.PAIE || userId === ownerId))
    .map(({ href, label, icon }: any) => ({ href, label, icon, keywords: `${label} navigation page` }));
  const isAssistantWorkspace = effectivePathname === "/assistant-mohasib";
  const topBarVisible = !isAssistantWorkspace || assistantTopBarVisible;
  useEffect(() => {
    if (!searchParams.get("dossier_id")) {
      document.cookie = "active_dossier_id=; path=/; max-age=0";
    }
  }, [pathname, searchParams]);

  // Dossier sub-routes have their own DossierShell — don't double-wrap.
  // All hooks must run before this early return (Rules of Hooks).
  const isDossierWorkspace = /^\/comptable-pro\/dossiers\/[0-9a-f-]{36}/.test(pathname);
  if (isDossierWorkspace) {
    return children;
  }

  const availableModuleLinks = new Set(topBarItems.map(item => item.href));
  if (allowed("invoice:read")) availableModuleLinks.add("/devis");
  if (allowed("report:read")) availableModuleLinks.add("/assistant-mohasib");
  if (canManageIntegrations) availableModuleLinks.add(WORKSPACE_INTEGRATIONS_PATH);
  const isModuleLinkAvailable = (href: string) => {
    const path = href.split("?")[0];
    return [...availableModuleLinks].some(base => workspaceSectionIsCurrent(base, path))
      && visibleOnPlan(path) && entitled(featureForPath(path));
  };
  const modules = showModuleNavigation ? workspaceModules
    .filter(module => !HIDDEN_SIDEBAR_MODULES.has(module.id))
    .map(module => ({
      ...module,
      sections: module.sections.filter(section => allowed(section.permission)
        && (section.href ? !HIDDEN_SIDEBAR_LINKS.has(section.href) && isModuleLinkAvailable(section.href) : section.description)),
    })).filter(module => module.sections.length > 0) : [];
  const mobileModules = modules.filter(module => ["workspace", "accounting", "people"].includes(module.id));
  const preview = showModuleNavigation && modulePreview?.page === page ? modulePreview : null;
  const routeModule = modules.find(module => module.id === searchParams.get("module")
    && currentWorkspaceLink(module, modulePathname, searchParams));
  const activeModule = modules.find(module => module.id === preview?.moduleId)
    ?? routeModule
    ?? modules.find(module => currentWorkspaceLink(module, modulePathname, searchParams))
    ?? modules[0];
  const activePreview = preview && activeModule?.id === preview.moduleId ? preview.section : null;

  function selectModule(module: WorkspaceModule) {
    setModulePanelCollapsed(false);
    if (module.id === activeModule?.id) return;
    const destination = workspaceLinks(module)[0]?.href;
    if (destination) {
      setModulePreview(null);
      router.push(destination);
    } else {
      setModulePreview({ page, moduleId: module.id, section: module.sections[0] });
    }
  }

  const isActive = (href: string) => {
    if (href === "/factures") {
      return effectivePathname === "/factures" || effectivePathname.startsWith("/factures/");
    }
    return effectivePathname === href;
  };

  const trialDays = accountState?.trial_ends_at ? Math.ceil((new Date(accountState.trial_ends_at).getTime() - referenceTime) / 86400000) : null;
  const isTrial = accountState?.subscription_status === "trial";
  const trialSummary = accountState ? {
    invoices: Number(accountState.trial_invoices_used ?? 0),
    ocr: Number(accountState.trial_ocr_used ?? 0),
    bank: Number(accountState.trial_bank_statements_used ?? 0),
    clients: Number(accountState.trial_clients_used ?? 0),
    transactions: Number(accountState.trial_transactions_used ?? 0),
    entries: Number(accountState.trial_accounting_entries_used ?? 0),
  } : null;
  const freeInvoiceNav = [
    {
      href: "/factures",
      icon: NAVIGATION_ICONS.invoices,
      label: "Factures",
      active: isActive("/factures") && searchParams.get("mode") !== "devis"
        && !(guestMode && pathname.startsWith("/facturation/devis")),
    },
    {
      href: guestMode ? "/facturation/devis" : "/devis",
      icon: NAVIGATION_ICONS.quotes,
      label: "Devis",
      active: guestMode
        ? pathname.startsWith("/facturation/devis") || pathname === "/devis"
        : pathname === "/devis" || (pathname === "/factures" && searchParams.get("mode") === "devis"),
    },
    {
      href: "/clients",
      icon: NAVIGATION_ICONS.clients,
      label: WORKSPACE_LABELS.CLIENTS,
      active: isActive("/clients"),
    },
  ];

  async function signOut() {
    await supabase.auth.signOut();
    router.push("/connexion");
    router.refresh();
  }

  // ── Desktop sidebar content ────────────────────────────────────────────────

  const sidebarContent = (
    <>
      <header className={`relative flex h-14 shrink-0 items-center ${sidebarCollapsed || activeModule ? "justify-center" : "px-4"}`}>
        <SidebarLogo compact={sidebarCollapsed || Boolean(activeModule)} color="var(--sidebar-logo)" textColor="var(--sidebar-wordmark)" />
      </header>
      {activeModule ? <WorkspaceModuleRail modules={modules} activeId={activeModule.id} onSelect={selectModule} /> : (
      <VStack as="nav" gap={3} paddingBlock={4} isScrollable className="flex-1">
        {freePlan ? freeInvoiceNav.map(({ href, icon: Icon, label, active }) => (
          <SidebarItemTooltip key={href} enabled={sidebarCollapsed} label={label}>
            <Link
              href={href}
              aria-label={label}
              aria-current={active ? "page" : undefined}
              className={`sidebar-nav-item mx-2 flex items-center py-2.5 text-[14px] transition-all ${sidebarCollapsed ? "justify-center px-0" : "gap-3 px-[10px]"} ${active ? "sidebar-nav-item--active" : ""}`}
            >
              <AstryxIcon icon={Icon} className="!size-sidebar-icon shrink-0" aria-hidden="true" />
              {!sidebarCollapsed && label}
            </Link>
          </SidebarItemTooltip>
        )) : [...NAV_MAIN, EXPORT_NAV_ITEM].filter(item => !HIDDEN_SIDEBAR_LINKS.has(item.href) && visibleOnPlan(item.href) && entitled(item.feature)).map(({ href, icon: Icon, label, permission }: any) => {
          const locked = !allowed(permission);
          return (
            <SidebarItemTooltip key={href} enabled={sidebarCollapsed} label={label}>
              <Link href={href} aria-label={label}
                className={`sidebar-nav-item flex items-center py-2.5 text-[14px] transition-all mx-2 ${sidebarCollapsed ? "justify-center px-0" : "gap-3 px-[10px]"} ${
                  isActive(href)
                    ? "sidebar-nav-item--active"
                    : locked
                      ? "sidebar-nav-item--locked"
                      : ""
                }`}>
                <AstryxIcon icon={Icon} className="!size-sidebar-icon shrink-0" aria-hidden="true" />
                {!sidebarCollapsed && label}
                {!sidebarCollapsed && locked && <Lock size={11} className="ml-auto" />}
              </Link>
            </SidebarItemTooltip>
          );
        })}
      </VStack>
      )}

      {guestMode ? (
        <div className="flex flex-shrink-0 items-center border-t border-white/10 p-3">
          <Link href="/inscription?mode=invoicing" aria-label="Créer un compte gratuit" className="flex min-h-10 min-w-0 flex-1 items-center justify-center border border-workspace-accent bg-workspace-accent px-2 text-center text-[12px] font-semibold text-white transition-colors hover:brightness-90">
            {sidebarCollapsed ? "+" : "Créer un compte gratuit"}
          </Link>
        </div>
      ) : null}

    </>
  );

  return (
    <PlanEntitlementsProvider value={entitlements}>
      <AccountOwnerProvider ownerId={ownerId} userId={userId}>
      <TrialLimitModal />
      <PermissionBoundary permissions={permissions}>
      <div
        className="mohasib-app flex h-[100dvh] overflow-hidden"
        data-sidebar-collapsed={sidebarCollapsed ? "true" : "false"}
        data-erp-navigation={activeModule ? (modulePanelCollapsed ? "compact" : "expanded") : undefined}
      >

        <SettingsPopupProvider enabled={!guestMode && !accountState?.is_suspended} initialSettings={initialSettings}>
        {/* Desktop sidebar */}
        <aside
          id="workspace-sidebar"
          className="app-sidebar fixed z-20 hidden max-h-[calc(100dvh-24px)] w-[var(--sidebar-width)] flex-col transition-[width] duration-200 md:flex"
        >
          {sidebarContent}
          {!freePlan && topBarVisible && <SidebarChatLauncher userName={userName}
            showLauncher={Boolean(userId && !guestMode && allowed("report:read"))} />}
        </aside>
        {activeModule && !modulePanelCollapsed && (
          <WorkspaceModuleSections
            module={activeModule}
            currentHref={currentWorkspaceLink(activeModule, modulePathname, searchParams)?.href}
            preview={activePreview}
            topBarVisible={topBarVisible}
            onPreview={section => setModulePreview({ page, moduleId: activeModule.id, section })}
            onNavigate={() => setModulePreview(null)}
          />
        )}
        <SidebarToggle
          collapsed={activeModule ? modulePanelCollapsed : sidebarCollapsed}
          controls={activeModule ? "workspace-module-sections" : "workspace-sidebar"}
          onToggle={activeModule ? () => setModulePanelCollapsed(value => !value) : toggleSidebarCollapsed}
        />

        {/* Main */}
        <div
          className="mohasib-main-column flex h-[100dvh] min-w-0 flex-1 flex-col overflow-hidden transition-[margin] duration-200 md:ml-[var(--workspace-content-inset)]"
        >
          {topBarVisible && (
            <>
              <AppTopBar
                items={topBarItems}
                userName={userName}
                userEmail={userEmail}
                roleLabel={roleLabel}
                userId={userId}
                invoicingOnly={freePlan}
                companyName={businessWorkspaceLabel}
                companyItems={cabinetCompanies.map(company => ({
                  href: `/comptable-pro/dossiers/${company.id}/tableau-de-bord`,
                  label: company.name,
                }))}
                settingsHref="/parametres"
                dossiersHref={isFiduciaire && accessScope !== "business_only" ? "/comptable-pro/dossiers" : undefined}
                onSignOut={signOut}
                guestMode={guestMode}
              />
            </>
          )}

          {isAssistantWorkspace && !assistantTopBarVisible && (
            <button
              type="button"
              onClick={() => setAssistantTopBarVisible(true)}
              className="fixed left-1/2 top-2 z-[60] flex -translate-x-1/2 items-center gap-1 text-[11px] font-medium text-[#777E8B] transition-colors hover:text-[#1A1A2E] focus-visible:outline-none focus-visible:text-gold"
              aria-label="Afficher la barre supérieure"
              title="Afficher la barre supérieure"
            >
              <ChevronDown size={13} />
              <span className="hidden sm:inline">Afficher la barre</span>
            </button>
          )}

          {/* Page content */}
          <main className="app-content-frame flex-1 overflow-hidden flex flex-col">
            <div className="app-content-surface flex min-h-0 flex-1 flex-col overflow-hidden">
              <WorkspacePageSurface
                topBarVisible={topBarVisible}
                leading={
                  <>
                    <MobileNavigation items={[...(freePlan ? freeInvoiceNav : []), ...topBarItems.filter(item => !HIDDEN_SIDEBAR_LINKS.has(item.href))]}
                      modules={mobileModules} workspace={businessWorkspaceLabel} onSignOut={signOut}
                      modulePathname={modulePathname} activeModuleId={activeModule?.id} activePreview={activePreview}
                      onPreview={(module, section) => setModulePreview({ page, moduleId: module.id, section })}
                      onNavigate={() => setModulePreview(null)} />
                    {accountState?.is_suspended && <div className="bg-red-700 px-4 py-2 text-center text-[11px] font-semibold text-white">Ce compte est suspendu. {accountState.suspended_reason || "Contactez le support Mohasib."}</div>}
                    {!accountState?.is_suspended && accountState?.subscription_status === "grace" && <div className="bg-amber-100 px-4 py-2 text-center text-[11px] font-semibold text-amber-900">Votre abonnement est arrivé à échéance. Renouvelez-le pour conserver toutes les fonctionnalités.</div>}
                    {!accountState?.is_suspended && accountState?.subscription_status === "expired" && <div className="bg-red-100 px-4 py-2 text-center text-[11px] font-semibold text-red-800">Votre abonnement a expiré. Les fonctionnalités premium sont en lecture seule.</div>}
                    {!accountState?.is_suspended && isTrial && trialDays !== null && trialDays >= 0 && (
                      <div className="bg-amber-100 px-4 py-2 text-center text-[11px] font-semibold text-amber-900">
                        <span className="hidden sm:inline">
                          Essai gratuit — {trialDays} jour{trialDays > 1 ? "s" : ""} restant{trialDays > 1 ? "s" : ""} · Factures {trialSummary?.invoices ?? 0}/{TRIAL_LIMITS.invoices} · Clients {trialSummary?.clients ?? 0}/{TRIAL_LIMITS.clients} · Transactions {trialSummary?.transactions ?? 0}/{TRIAL_LIMITS.transactions} · Écritures {trialSummary?.entries ?? 0}/{TRIAL_LIMITS.accounting_entries} ·{" "}
                        </span>
                        <span className="sm:hidden">Essai · {trialDays}j restants · </span>
                        <Link href="/tarifs" className="underline">Passer à un plan payant</Link>
                      </div>
                    )}
                  </>
                }
              >
                <section className={activePreview ? "hidden" : "contents"}>
                  {accountState?.is_suspended ? <AccessRestricted reason="suspended" /> : pageAllowed ? children : <AccessRestricted reason={featureAllowed && routeAvailable ? "permission" : "plan"} />}
                </section>
                {activeModule && activePreview && (
                  <WorkspaceModulePreview module={activeModule} section={activePreview} onClose={() => setModulePreview(null)} />
                )}
              </WorkspacePageSurface>
            </div>
          </main>
        </div>

        </SettingsPopupProvider>
      </div>
      </PermissionBoundary>
      </AccountOwnerProvider>
    </PlanEntitlementsProvider>
  );
}
