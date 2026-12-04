"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Building2, Lock } from "lucide-react";
import { useSidebarCollapsed } from "@/hooks/useSidebarCollapsed";
import { SIDEBAR_ICONS as NAVIGATION_ICONS } from "@/lib/sidebar-icons";
import { usePermissions } from "@/hooks/usePermissions";
import AccessRestricted from "@/components/AccessRestricted";
import PermissionBoundary from "@/components/PermissionBoundary";
import { type PlanEntitlements, type PlanFeature } from "@/lib/plan-features";
import { PlanEntitlementsProvider } from "@/hooks/usePlanEntitlements";
import { AccountOwnerProvider } from "@/hooks/useAccountOwner";
import AppTopBar from "@/components/AppTopBar";
import SidebarGlass from "@/components/SidebarGlass";
import SidebarLogo from "@/components/SidebarLogo";
import SidebarChatLauncher from "@/components/SidebarChatLauncher";
import SidebarToggle from "@/components/SidebarToggle";
import SidebarItemTooltip from "@/components/SidebarItemTooltip";
import MohasibToaster from "@/components/MohasibToaster";
import MobileNavigation from "@/components/MobileNavigation";
import WorkspacePageSurface from "@/components/WorkspacePageSurface";
import { CLIENT_DOSSIER_SETTINGS_TABS, DOSSIER_SETTINGS_TABS } from "@/lib/settings-navigation";

const EXPORT_SLUG = "exports";
const CLIENT_PORTAL_BLOCKED_SLUGS = ["transactions", "ecritures", "tva", "exports"];

// Keep dossier workspaces aligned with the default account navigation. Pages are
// shared wherever possible; only the dossier-prefixed href changes.
const NAV_ITEMS = [
  { slug: "tableau-de-bord", icon: NAVIGATION_ICONS.dashboard, label: "Tableau de bord", permission: "report:read" },
  { slug: "factures", icon: NAVIGATION_ICONS.invoices, label: "Factures", permission: "invoice:read" },
  { slug: "achats", icon: NAVIGATION_ICONS.purchases, label: "Achats", permission: "document:read" },
  { slug: "notes-de-frais", icon: NAVIGATION_ICONS.receipts, label: "Notes de frais", permission: "document:read" },
  { slug: "recouvrement", icon: NAVIGATION_ICONS.payments, label: "Recouvrement", permission: "invoice:read" },
  { slug: "a-payer", icon: NAVIGATION_ICONS.payments, label: "À payer", permission: "invoice:read" },
  { slug: "analyse", icon: NAVIGATION_ICONS.transactions, label: "Analyse", permission: "accounting:read" },
  { slug: "clients", icon: NAVIGATION_ICONS.clients, label: "Clients", permission: "invoice:read" },
  { slug: "transactions", icon: NAVIGATION_ICONS.transactions, label: "Transactions", permission: "accounting:read" },
  { slug: "ecritures", icon: NAVIGATION_ICONS.entries, label: "Écritures", permission: "accounting:read" },
  { slug: "exports", icon: NAVIGATION_ICONS.exports, label: "Exports", permission: "report:export", feature: "export_fiduciaire" as PlanFeature },
  { slug: "archive", icon: NAVIGATION_ICONS.archive, label: "Archive", permission: "document:read" },
].filter((item) => !["ecritures"].includes(item.slug));

interface DossierMeta {
  id: string;
  raison_sociale: string;
  ice: string | null;
  regime_tva: string | null;
}

interface Props {
  children: React.ReactNode;
  dossier: DossierMeta;
  dossiers?: DossierMeta[];
  userId?: string | null;
  userName?: string | null;
  userEmail?: string | null;
  userCompany?: string | null;
  userAvatar?: string | null;
  permissions?: string[] | null;
  roleLabel?: string | null;
  isClientPortal?: boolean;
  entitlements: PlanEntitlements;
  ownerId: string;
}

export default function DossierShell({ children, dossier, dossiers = [], userId, userName, userEmail, userCompany, permissions = null, roleLabel, isClientPortal = false, entitlements, ownerId }: Props) {
  const { collapsed: sidebarCollapsed, toggleCollapsed: toggleSidebarCollapsed } = useSidebarCollapsed();
  const pathname = usePathname();
  const router = useRouter();
  const supabase = createClient();
  const { can } = usePermissions(permissions);
  const allowed = (permission?: string) => !permission || can(...permission.split(":") as [string, string]);
  const entitled = (feature?: PlanFeature) => !feature || entitlements.features[feature];

  useEffect(() => {
    document.cookie = `last_dossier_id=${dossier.id}; path=/; max-age=31536000; samesite=lax`;
  }, [dossier.id]);

  const base = `/comptable-pro/dossiers/${dossier.id}`;
  const isSettingsWorkspace = pathname.startsWith(`${base}/parametres`) || pathname.startsWith(`${base}/settings`);
  const settingsTabs = isClientPortal ? CLIENT_DOSSIER_SETTINGS_TABS : DOSSIER_SETTINGS_TABS;
  const currentSlug = pathname.split(`${base}/`)[1]?.split("/")[0];
  const currentItem = NAV_ITEMS.find(item => item.slug === currentSlug);
  const permissionAllowed = allowed(currentItem?.permission);
  const featureAllowed = entitled(currentItem?.feature);
  const clientPortalBlocked = isClientPortal && CLIENT_PORTAL_BLOCKED_SLUGS.includes(currentSlug ?? "");
  const pageAllowed = permissionAllowed && featureAllowed && !clientPortalBlocked;
  const topBarItems = NAV_ITEMS
    .filter(item => entitled(item.feature))
    .map(({ slug, icon, label }) => ({ href: `${base}/${slug}`, label, icon, keywords: `${label} navigation page` }));
  const sidebarItems = NAV_ITEMS.filter(item => item.slug !== "achats"
    && entitled(item.feature) && !(isClientPortal && item.slug === EXPORT_SLUG));

  function isActive(slug: string) {
    const href = `${base}/${slug}`;
    return pathname === href || pathname.startsWith(href + "/");
  }

  async function signOut() {
    await supabase.auth.signOut();
    router.push("/connexion");
    router.refresh();
  }

  const SidebarContent = () => (
    <>
      <div className={`relative flex h-14 flex-shrink-0 items-center border-b border-[#deddd9] ${sidebarCollapsed ? "justify-center px-0" : "px-[18px]"}`}>
        <SidebarLogo compact={sidebarCollapsed} color="var(--sidebar-logo)" textColor="var(--sidebar-wordmark, #000000)" />
      </div>
      <nav className="flex-1 overflow-y-auto py-3">
        <>
          {sidebarItems.map(({ slug, icon: Icon, label, permission }) => {
              const locked = !allowed(permission) || (isClientPortal && CLIENT_PORTAL_BLOCKED_SLUGS.includes(slug));
              return (
              <SidebarItemTooltip key={slug} enabled={sidebarCollapsed} label={label}>
                <Link href={`${base}/${slug}`} aria-label={label}
                  className={`sidebar-nav-item flex items-center py-[13px] text-[13px] transition-all mx-2 ${sidebarCollapsed ? "justify-center px-0" : "gap-3 px-[10px]"} ${
                    isActive(slug)
                      ? "sidebar-nav-item--active"
                      : locked
                        ? "sidebar-nav-item--locked"
                        : ""
                  }`}>
                  <Icon size={sidebarCollapsed ? 19 : 16} />
                  {!sidebarCollapsed && label}
                  {!sidebarCollapsed && locked && <Lock size={11} className="ml-auto" />}
                </Link>
              </SidebarItemTooltip>
              );
            })}
            <SidebarItemTooltip enabled={sidebarCollapsed} label="Paramètres">
              <Link
                href={`${base}/parametres`}
                aria-label="Paramètres"
                className={`sidebar-nav-item mx-2 flex items-center py-[13px] text-[13px] transition-all ${sidebarCollapsed ? "justify-center px-0" : "gap-3 px-[10px]"}`}
              >
                <NAVIGATION_ICONS.settings size={sidebarCollapsed ? 19 : 16} />
                {!sidebarCollapsed && "Paramètres"}
              </Link>
            </SidebarItemTooltip>
        </>
      </nav>
    </>
  );

  return (
    <PlanEntitlementsProvider value={entitlements}>
      <AccountOwnerProvider ownerId={ownerId} userId={userId}>
      <MohasibToaster />
      <PermissionBoundary permissions={permissions}>
      <div
        className="mohasib-app flex h-screen overflow-hidden"
        data-sidebar-collapsed={sidebarCollapsed ? "true" : "false"}
      >

          {/* Desktop sidebar */}
          <aside
            id="dossier-sidebar"
            className="app-sidebar fixed z-20 hidden max-h-[calc(100dvh-24px)] w-[var(--sidebar-width)] flex-col border border-black/10 transition-[width] duration-200 md:flex"
          >
            <SidebarGlass />
            <SidebarContent />
            <SidebarChatLauncher dossierId={dossier.id} userName={userName} showLauncher={Boolean(userId)} />
          </aside>
          <SidebarToggle collapsed={sidebarCollapsed} controls="dossier-sidebar" onToggle={toggleSidebarCollapsed} />

          {/* Right column: search top bar + scrollable page content */}
          <div className="mohasib-main-column flex flex-col flex-1 min-w-0 h-screen overflow-hidden transition-[margin] duration-200 md:ml-[var(--workspace-inset)]">
            <AppTopBar
              items={topBarItems}
              userName={userName}
              userEmail={userEmail}
              roleLabel={roleLabel}
              userId={userId}
              companyName={dossier.raison_sociale || userCompany || "Dossier"}
              companyItems={dossiers.map(company => ({
                href: `/comptable-pro/dossiers/${company.id}/tableau-de-bord`,
                label: company.raison_sociale,
                active: company.id === dossier.id,
              }))}
              companySettingsHref={`${base}/parametres?tab=entreprise`}
              settingsHref={`${base}/parametres`}
              dossiersHref={!isClientPortal ? "/comptable-pro/dossiers" : undefined}
              onSignOut={signOut}
              dossierId={dossier.id}
            />
            <main className="app-content-frame flex-1 overflow-hidden flex flex-col">
              <div className="app-content-surface flex min-h-0 flex-1 flex-col overflow-hidden">
                <WorkspacePageSurface leading={
                  <MobileNavigation items={[...sidebarItems
                    .filter(item => allowed(item.permission) && !(isClientPortal && CLIENT_PORTAL_BLOCKED_SLUGS.includes(item.slug)))
                    .map(({ slug, label, icon }) => ({ href: `${base}/${slug}`, label, icon })),
                    { href: `${base}/parametres`, label: "Paramètres", icon: NAVIGATION_ICONS.settings },
                    ...(!isClientPortal ? [{ href: "/comptable-pro", label: "Tous les dossiers", icon: Building2 }] : [])]} workspace={dossier.raison_sociale} sections={isSettingsWorkspace ? settingsTabs.map(item => ({ href: `${pathname}?tab=${item.id}`, label: item.label })) : []} onSignOut={signOut} />
                }>
                  {pageAllowed ? children : <AccessRestricted backHref="/comptable-pro" reason={featureAllowed ? "permission" : "plan"} />}
                </WorkspacePageSurface>
              </div>
            </main>
          </div>

      </div>
      </PermissionBoundary>
      </AccountOwnerProvider>
    </PlanEntitlementsProvider>
  );
}
