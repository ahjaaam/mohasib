"use client";

import Link from "next/link";
import type { IconType } from "react-icons";
import { SIDEBAR_ICONS } from "@/lib/sidebar-icons";
import { Button } from "@astryxdesign/core/Button";
import { Icon as AstryxIcon } from "@astryxdesign/core/Icon";
import { Heading, Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { WORKSPACE_INTEGRATIONS_PATH } from "@/lib/workspace-integrations";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";
import { ROUTES } from "@/lib/routes";
import { WORKSPACE_LABELS } from "@/lib/workspace-labels";
import {
  ArrowLeft, ArrowLeftRight, Archive, BookOpen, CalendarDays, ChartNoAxesCombined,
  ClipboardList, Clock3, Download, FileText, FolderKanban, LayoutDashboard,
  Package, Plug, Receipt, Users, Wallet, type LucideIcon,
} from "lucide-react";

type WorkspaceLink = { label: string; icon: LucideIcon; href: string; matchPath?: string };
export type WorkspaceSection = Omit<WorkspaceLink, "href"> & {
  href?: WorkspaceLink["href"];
  description?: string;
  permission?: string;
};

export type WorkspaceModule = {
  id: string;
  label: string;
  icon: IconType;
  sections: WorkspaceSection[];
};

export const workspaceModules: WorkspaceModule[] = [
  {
    id: "accounting", label: "Comptabilité", icon: SIDEBAR_ICONS.accounting,
    sections: [
      { label: WORKSPACE_LABELS.OVERVIEW, icon: LayoutDashboard, href: ROUTES.DASHBOARD, permission: "report:read" },
      { label: WORKSPACE_LABELS.BANK_ACCOUNTS, icon: NAVIGATION_ICONS.bankAccounts, href: ROUTES.BANK_ACCOUNTS, permission: "accounting:read" },
      { label: "Transactions", icon: ArrowLeftRight, href: ROUTES.TRANSACTIONS },
      { label: "Analyses", icon: ChartNoAxesCombined, href: ROUTES.ANALYSE, permission: "accounting:read" },
      { label: "Factures", icon: FileText, href: ROUTES.FACTURES },
      { label: "Achats", icon: FileText, href: `${ROUTES.INBOX}?view=pending` },
      { label: "Paiements", icon: Receipt, href: ROUTES.A_PAYER, permission: "invoice:read" },
      { label: "Recouvrement", icon: Wallet, href: ROUTES.RECOUVREMENT, permission: "invoice:read" },
      { label: WORKSPACE_LABELS.CLIENTS, icon: Users, href: ROUTES.CLIENTS },
      { label: "Fournisseurs", icon: Users, href: `${ROUTES.INBOX}?view=suppliers`, matchPath: `${ROUTES.INBOX}/fournisseurs` },
      { label: "L’archive", icon: Archive, href: ROUTES.ARCHIVE },
      { label: "Écritures", icon: BookOpen, href: ROUTES.ECRITURES_AUTOMATIQUES },
      { label: WORKSPACE_LABELS.FINANCIAL_STATEMENTS, icon: FileText, href: ROUTES.ETATS_FINANCIERS, permission: "accounting:read" },
      { label: "PCGE", icon: BookOpen, href: ROUTES.PCGE, permission: "accounting:read" },
      { label: "Exports", icon: Download, href: ROUTES.EXPORT },
    ],
  },
  {
    id: "purchases", label: "Achats", icon: SIDEBAR_ICONS.purchases,
    sections: [
      { label: "Factures", icon: FileText, href: `${ROUTES.INBOX}?view=pending&module=purchases` },
      { label: "Fournisseurs", icon: Users, href: `${ROUTES.INBOX}?view=suppliers&module=purchases`, matchPath: `${ROUTES.INBOX}/fournisseurs` },
      { label: "Notes de frais", icon: Receipt, href: "/notes-de-frais" },
      { label: "Bons de commandes", icon: ClipboardList, description: "Consultez les bons de commande de vos fournisseurs.", permission: "document:read" },
    ],
  },
  {
    id: "sales", label: "Commercial", icon: SIDEBAR_ICONS.sales,
    sections: [
      { label: "Aperçu des ventes", icon: ChartNoAxesCombined, href: ROUTES.VENTES, permission: "invoice:read" },
      { label: "Factures", icon: FileText, href: `${ROUTES.FACTURES}?module=sales` },
      { label: "Devis", icon: FileText, href: "/devis" },
      { label: "Produits et services", icon: Package, href: "/stocks?module=sales" },
      { label: WORKSPACE_LABELS.CLIENTS, icon: Users, href: `${ROUTES.CLIENTS}?module=sales` },
      { label: "Contrats", icon: ClipboardList, description: "Retrouvez les accords clients, leurs conditions et leurs dates de renouvellement." },
    ],
  },
  {
    id: "stocks", label: "Stocks", icon: SIDEBAR_ICONS.stocks,
    sections: [
      { label: "Articles", icon: Package, href: "/stocks" },
      { label: "Mouvements", icon: ArrowLeftRight, href: "/stocks/mouvements" },
    ],
  },
  {
    id: "projects", label: WORKSPACE_LABELS.PROJECTS, icon: SIDEBAR_ICONS.projects,
    sections: [
      { label: "Vue d’ensemble", icon: FolderKanban, href: ROUTES.PROJECTS, permission: "invoice:read" },
      { label: "Jalons", icon: CalendarDays, description: "Suivez les livrables, les validations clients et les étapes à facturer.", permission: "invoice:read" },
      { label: "Temps de travail", icon: Clock3, description: "Consultez et validez les heures passées sur chaque projet.", permission: "invoice:read" },
    ],
  },
  {
    id: "people", label: "Ressources humaines", icon: SIDEBAR_ICONS.people,
    sections: [
      { label: "Équipe", icon: Users, href: ROUTES.RH_EQUIPE },
      { label: "Congés et absences", icon: CalendarDays, href: ROUTES.RH_ABSENCES },
      { label: "Disponibilités", icon: Clock3, href: ROUTES.RH_DISPONIBILITES },
      { label: "Paie", icon: Wallet, href: ROUTES.PAIE },
      { label: "Bulletins de paie", icon: FileText, href: ROUTES.PAIE_BULLETINS },
    ],
  },
  {
    id: "workspace", label: WORKSPACE_LABELS.SETTINGS, icon: SIDEBAR_ICONS.settings,
    sections: [
      { label: WORKSPACE_LABELS.AUTOMATISATIONS, icon: NAVIGATION_ICONS.automations, href: ROUTES.AUTOMATISATIONS },
      { label: WORKSPACE_LABELS.CONTACTS, icon: Users, href: ROUTES.CONTACTS },
      { label: "Calendrier", icon: CalendarDays, href: ROUTES.CALENDRIER, permission: "accounting:read" },
      { label: "Archives", icon: Archive, href: `${ROUTES.ARCHIVE}?module=workspace` },
      { label: "Intégrations", icon: Plug, href: WORKSPACE_INTEGRATIONS_PATH },
    ],
  },
];

export function workspaceSectionIsCurrent(href: string, pathname: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function workspaceLinks(module: WorkspaceModule) {
  return module.sections.flatMap(({ href, label, icon, matchPath }) => href ? [{ href, label, icon, matchPath }] : []);
}

export function currentWorkspaceLink(module: WorkspaceModule, pathname: string, searchParams: Pick<URLSearchParams, "get">) {
  const purchaseView = searchParams.get("view")
    ?? (searchParams.get("supplier") || searchParams.get("tab") === "suppliers" ? "suppliers" : "pending");
  const purchaseSection = purchaseView === "suppliers" ? "suppliers" : "pending";
  return workspaceLinks(module).filter(link => {
    const [path, query] = link.href.split("?");
    const params = new URLSearchParams(query);
    const targetModule = params.get("module");
    if (targetModule && targetModule !== searchParams.get("module")) return false;
    if (link.matchPath && workspaceSectionIsCurrent(link.matchPath, pathname)) return true;
    if (!workspaceSectionIsCurrent(path, pathname)) return false;
    return Array.from(params).every(([name, value]) =>
      (pathname === ROUTES.INBOX && name === "view" ? purchaseSection : searchParams.get(name)) === value,
    );
  }).sort((a, b) => b.href.length - a.href.length)[0];
}

export function WorkspaceModuleRail({ modules, activeId, onSelect }: {
  modules: WorkspaceModule[];
  activeId: string;
  onSelect: (module: WorkspaceModule) => void;
}) {
  return (
    <VStack as="nav" aria-label="Modules" hAlign="center" gap={4} paddingBlock={4} isScrollable>
      {modules.map(module => {
        const Icon = module.icon;
        return (
          <Button
            key={module.id}
            label={module.label}
            tooltip={module.label}
            icon={<AstryxIcon icon={Icon} className="!size-sidebar-icon shrink-0" aria-hidden="true" />}
            isIconOnly
            variant="ghost"
            aria-pressed={module.id === activeId}
            className="erp-module-button"
            onClick={() => onSelect(module)}
          />
        );
      })}
    </VStack>
  );
}

const sectionClassName = "flex min-h-8 items-center rounded-md pe-2 text-left text-astryx-secondary data-[active=false]:hover:text-astryx-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";

export function WorkspaceModuleSections({ module, currentHref, preview, topBarVisible, onPreview, onNavigate }: {
  module: WorkspaceModule;
  currentHref?: string;
  preview: WorkspaceSection | null;
  topBarVisible: boolean;
  onPreview: (section: WorkspaceSection) => void;
  onNavigate: () => void;
}) {
  return (
    <aside id="workspace-module-sections" data-topbar-visible={topBarVisible ? "" : undefined}
      className="workspace-module-sections fixed bottom-16 z-20 ml-workspace-gutter hidden w-max max-w-40 overflow-y-auto md:block">
      <VStack gap={4} paddingBlock={3}>
        <Heading level={5} accessibilityLevel={2}>{module.label}</Heading>
        <WorkspaceSectionLinks module={module} currentHref={preview ? undefined : currentHref}
          preview={preview} onPreview={onPreview} onNavigate={onNavigate} />
      </VStack>
    </aside>
  );
}

export function WorkspaceSectionLinks({ module, currentHref, preview, onPreview, onNavigate }: {
  module: WorkspaceModule;
  currentHref?: string;
  preview?: WorkspaceSection | null;
  onPreview?: (section: WorkspaceSection) => void;
  onNavigate: () => void;
}) {
  return (
    <VStack as="nav" aria-label={module.label} gap={0.5}>
      {module.sections.map(section => {
        if (section.href) {
          const active = currentHref === section.href;
          return (
            <Link key={section.href} href={section.href} className={sectionClassName}
              aria-current={active ? "page" : undefined} data-active={active} onClick={onNavigate}>
              <Text type="label" size="sm" color="inherit" weight={active ? "bold" : undefined}>{section.label}</Text>
            </Link>
          );
        }
        if (!section.description || !onPreview) return null;
        const active = preview?.label === section.label;
        return (
          <button key={section.label} type="button" className={sectionClassName}
            aria-pressed={active} data-active={active} onClick={() => onPreview(section)}>
            <Text type="label" size="sm" color="inherit" weight={active ? "bold" : undefined}>{section.label}</Text>
          </button>
        );
      })}
    </VStack>
  );
}

export function WorkspaceModulePreview({ module, section, onClose }: {
  module: WorkspaceModule;
  section: WorkspaceSection;
  onClose: () => void;
}) {
  const Icon = section.icon;
  return (
    <VStack as="section" gap={4} hAlign="start" paddingBlock={4}>
      <Button label="Retour à la page" icon={<ArrowLeft size={16} aria-hidden="true" />} variant="ghost" onClick={onClose} />
      <VStack gap={3} padding={6} className="w-full max-w-xl rounded-lg border border-astryx-border">
        <Icon size={24} className="text-astryx-secondary" aria-hidden="true" />
        <Text type="supporting">{module.label} · Aperçu de l’interface</Text>
        <Heading level={2} accessibilityLevel={1}>{section.label}</Heading>
        <Text type="body">{section.description}</Text>
      </VStack>
    </VStack>
  );
}
