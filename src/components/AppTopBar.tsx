"use client";

import { useEffect, useMemo, useRef, useState, type ComponentType, type KeyboardEvent as ReactKeyboardEvent } from "react";
import Link from "next/link";
import { HStack } from "@astryxdesign/core/HStack";
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@astryxdesign/core/DropdownMenu";
import { Icon } from "@astryxdesign/core/Icon";
import { useOpenSettings } from "@/components/SettingsPopupProvider";
import { useRouter } from "next/navigation";
import { ArrowUpRight, FileMinus, FilePlus, Loader2, Plus, Search, UserPlus } from "lucide-react";
import { RiBriefcase4Fill, RiBuilding2Fill, RiFileTextFill, RiFolderFill, RiLockFill, RiMenuLine, RiPhoneFill, RiTruckFill, RiUpload2Fill } from "react-icons/ri";
import NotificationBell from "@/components/NotificationBell";
import NotificationsDock from "@/components/NotificationsDock";
import CompanySwitcher from "@/components/CompanySwitcher";
import SidebarAccountMenu from "@/components/SidebarAccountMenu";
import SupportTicketButton, { SupportTicketTrigger } from "@/components/SupportTicketButton";
import type { GlobalSearchKind, GlobalSearchResult } from "@/lib/global-search";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";
import { appUrl } from "@/lib/public-urls";
import { usePermissions } from "@/hooks/usePermissions";
import { usePlanEntitlements } from "@/hooks/usePlanEntitlements";
import { ROUTES } from "@/lib/routes";
import { WORKSPACE_LABELS } from "@/lib/workspace-labels";
import toast from "react-hot-toast";
import { stagePendingBankStatement } from "@/lib/pending-bank-statement";

const QUICK_UPLOAD_ENABLED = false;

export type TopBarSearchItem = {
  href: string;
  label: string;
  keywords?: string;
  icon: ComponentType<{ size?: string | number; className?: string }>;
};

type Props = {
  items: TopBarSearchItem[];
  primaryNav?: Array<{ href: string; label: string; active?: boolean }>;
  userName?: string | null;
  userEmail?: string | null;
  roleLabel?: string | null;
  userId?: string | null;
  dossierId?: string;
  invoicingOnly?: boolean;
  companyName?: string | null;
  companyItems?: Array<{ href: string; label: string; active?: boolean }>;
  companySettingsHref?: string;
  guestMode?: boolean;
  settingsHref?: string;
  dossiersHref?: string;
  onSignOut?: () => void | Promise<void>;
  onOpenMobileMenu?: () => void;
};

function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

const SEARCH_KIND_META: Record<GlobalSearchKind, { label: string; icon: TopBarSearchItem["icon"] }> = {
  client: { label: WORKSPACE_LABELS.CLIENTS, icon: RiBuilding2Fill },
  invoice: { label: "Factures", icon: RiFileTextFill },
  supplier: { label: "Fournisseurs", icon: RiTruckFill },
  transaction: { label: "Mouvements bancaires", icon: NAVIGATION_ICONS.transactions },
  document: { label: "Documents", icon: RiFolderFill },
  dossier: { label: "Dossiers", icon: RiBriefcase4Fill },
};

const SEARCH_FILTERS = [
  { value: "all", label: "Tous" },
  { value: "navigation", label: "Navigation" },
  ...Object.entries(SEARCH_KIND_META).map(([value, { label }]) => ({ value, label })),
];

export default function AppTopBar({
  items,
  primaryNav = [],
  userName,
  userEmail,
  roleLabel,
  userId,
  dossierId,
  invoicingOnly = false,
  companyName,
  companyItems = [],
  companySettingsHref,
  guestMode = false,
  settingsHref,
  dossiersHref,
  onSignOut,
  onOpenMobileMenu,
}: Props) {
  const router = useRouter();
  const openSettings = useOpenSettings();
  const { can } = usePermissions();
  const entitlements = usePlanEntitlements();
  const invoicePath = dossierId ? ROUTES.COMPTABLE_PRO_DOSSIER_FACTURES(dossierId) : ROUTES.FACTURES;
  const clientPath = dossierId ? `${ROUTES.COMPTABLE_PRO_DOSSIER(dossierId)}${ROUTES.CLIENTS}` : ROUTES.CLIENTS;
  const quickActions = [
    { label: "Nouvelle facture", icon: FilePlus, href: `${invoicePath}?newInvoice=1`, available: true },
    { label: "Nouveau client", icon: UserPlus, href: ROUTES.CLIENT_NOUVEAU(clientPath), available: true },
    { label: "Nouveau devis", icon: NAVIGATION_ICONS.quotes, href: ROUTES.DEVIS_NOUVEAU, available: !dossierId },
    { label: "Nouvel avoir client", icon: FileMinus, href: `${invoicePath}/avoirs/nouveau`, available: entitlements.features.avoirs },
  ].filter(action => action.available);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);
  const documentInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchFilter, setSearchFilter] = useState("all");
  const searchRecords = !guestMode && searchFilter !== "navigation";
  const [sidePanel, setSidePanel] = useState<"notifications" | "help" | null>(null);
  const [documentUploading, setDocumentUploading] = useState(false);
  const [recordMatches, setRecordMatches] = useState<GlobalSearchResult[]>([]);
  const [recordSearchLoading, setRecordSearchLoading] = useState(false);
  const [recordSearchFailed, setRecordSearchFailed] = useState(false);
  useEffect(() => {
    const openChat = () => {
      setSidePanel(null);
      setSearchOpen(false);
    };
    document.addEventListener("mohasib:open-chat", openChat);
    return () => document.removeEventListener("mohasib:open-chat", openChat);
  }, []);

  const matches = useMemo(() => {
    const normalizedQuery = normalize(query);
    if (!normalizedQuery || (searchFilter !== "all" && searchFilter !== "navigation")) return [];

    return items
      .filter((item) => normalize(`${item.label} ${item.keywords ?? ""}`).includes(normalizedQuery))
      .slice(0, 6);
  }, [items, query, searchFilter]);

  const groupedRecordMatches = useMemo(() => {
    return recordMatches.reduce((groups, result) => {
      const current = groups.get(result.kind) ?? [];
      current.push(result);
      groups.set(result.kind, current);
      return groups;
    }, new Map<GlobalSearchKind, GlobalSearchResult[]>());
  }, [recordMatches]);

  useEffect(() => {
    const trimmedQuery = query.trim();
    if (!searchRecords || trimmedQuery.length < 2) {
      setRecordMatches([]);
      setRecordSearchLoading(false);
      setRecordSearchFailed(false);
      return;
    }

    const controller = new AbortController();
    setRecordMatches([]);
    setRecordSearchLoading(true);
    setRecordSearchFailed(false);

    const timeout = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q: trimmedQuery });
        if (searchFilter !== "all") params.set("kind", searchFilter);
        const response = await fetch(`/api/search?${params}`, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!response.ok) throw new Error("Search failed");
        const payload = await response.json() as { results?: GlobalSearchResult[] };
        if (!controller.signal.aborted) {
          setRecordMatches(Array.isArray(payload.results) ? payload.results : []);
        }
      } catch (error) {
        if (!controller.signal.aborted && (error as Error).name !== "AbortError") {
          setRecordMatches([]);
          setRecordSearchFailed(true);
        }
      } finally {
        if (!controller.signal.aborted) setRecordSearchLoading(false);
      }
    }, 250);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [query, searchFilter, searchRecords]);

  useEffect(() => {
    function handlePointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node) &&
          !(event.target instanceof Element && event.target.closest(".app-search-filter-menu"))) {
        setSearchOpen(false);
      }
      if (event.target instanceof Element &&
          !event.target.closest('#mohasib-notifications-dock, #mohasib-help-dock, [aria-controls="mohasib-notifications-dock"], [aria-controls="mohasib-help-dock"]')) {
        setSidePanel(null);
      }
    }

    function handleShortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        if (event.target instanceof Element && event.target.closest("#mohasib-floating-chat")) return;
        event.preventDefault();
        setSidePanel(null);
        setSearchOpen(true);
      }
      if (event.key === "Escape" && !event.defaultPrevented &&
          !(event.target instanceof Element && event.target.closest(".app-search-filter-menu"))) {
        const dock = document.activeElement?.closest("#mohasib-notifications-dock, #mohasib-help-dock");
        if (dock) rootRef.current?.querySelector<HTMLButtonElement>(`[aria-controls="${dock.id}"]`)?.focus();
        setSidePanel(null);
        setSearchOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleShortcut);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleShortcut);
    };
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    if (window.matchMedia("(min-width: 768px)").matches) {
      inputRef.current?.focus();
    } else {
      mobileInputRef.current?.focus();
    }
  }, [searchOpen]);

  useEffect(() => {
    const sideCardOpen = sidePanel !== null;
    document.documentElement.classList.toggle("mohasib-side-card-open", sideCardOpen);
    return () => document.documentElement.classList.remove("mohasib-side-card-open");
  }, [sidePanel]);

  function toggleSidePanel(panel: "notifications" | "help") {
    setSidePanel(current => current === panel ? null : panel);
    setSearchOpen(false);
  }

  function closeSidePanel(id: string) {
    setSidePanel(null);
    rootRef.current?.querySelector<HTMLButtonElement>(`[aria-controls="${id}"]`)?.focus();
  }

  function openResult(href: string) {
    setSearchOpen(false);
    setQuery("");
    if (!openSettings(href)) router.push(href);
  }

  function handleSearchKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      setSearchOpen(false);
      event.currentTarget.blur();
    }
    const firstHref = matches[0]?.href ?? recordMatches[0]?.href;
    if (event.key === "Enter" && firstHref) {
      event.preventDefault();
      openResult(firstHref);
    }
  }

  const searchFilterOptions = SEARCH_FILTERS.filter(({ value }, index) =>
    index < 2 || (!guestMode && (!invoicingOnly || value === "client" || value === "invoice"))
  );
  const activeSearchFilter = searchFilterOptions.find(({ value }) => value === searchFilter) ?? SEARCH_FILTERS[0];
  const searchFilterMenu = (
    <DropdownMenu
      button={{
        label: activeSearchFilter.label,
        "aria-label": `Type de résultat : ${activeSearchFilter.label}`,
        variant: "ghost",
        size: "sm",
        className: "app-search-filter-button max-w-40 shrink-0 sm:max-w-48",
      }}
      className="app-search-filter-menu"
      menuWidth="max-content"
    >
      <DropdownMenuRadioGroup
        value={searchFilter}
        onChange={(value) => {
          setSearchFilter(value);
          setSearchOpen(true);
        }}
        label="Type de résultat"
      >
        {searchFilterOptions.map(({ value, label }) => (
          <DropdownMenuRadioItem key={value} value={value} label={label} />
        ))}
      </DropdownMenuRadioGroup>
    </DropdownMenu>
  );

  function renderSearchField(mobile: boolean) {
    const id = mobile ? "app-global-search-mobile" : "app-global-search";
    const visibility = mobile ? "md:hidden" : "hidden md:flex";

    return (
      <HStack gap={2} vAlign="center" padding={1}
        className={`app-search-field h-9 ${visibility}`}>
        {searchFilterMenu}
        <Search size={17} strokeWidth={1.8} aria-hidden="true" className="app-topbar-search-icon shrink-0" />
        <input
          ref={mobile ? mobileInputRef : inputRef}
          id={id}
          type="search"
          value={query}
          onFocus={() => {
            setSearchOpen(true);
            setSidePanel(null);
          }}
          onChange={(event) => {
            setQuery(event.target.value);
            setSearchOpen(true);
          }}
          onKeyDown={handleSearchKeyDown}
          placeholder="Rechercher…"
          autoComplete="off"
          className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-sm outline-none"
          role="combobox"
          aria-label="Rechercher dans Mohasib"
          aria-autocomplete="list"
          aria-expanded={searchOpen && query.trim().length > 0}
          aria-controls={searchOpen && query.trim() ? "app-global-search-results" : undefined}
          aria-keyshortcuts="Meta+K Control+K"
        />
      </HStack>
    );
  }

  function destinationPath(slug: string) {
    return dossierId ? `/comptable-pro/dossiers/${dossierId}/${slug}` : `/${slug}`;
  }

  async function uploadDocument(file: File) {
    setDocumentUploading(true);
    const toastId = toast.loading("Analyse du document…");

    try {
      const classifyForm = new FormData();
      classifyForm.set("file", file);
      const classifyResponse = await fetch("/api/ocr/classify", { method: "POST", body: classifyForm });
      const classification = await classifyResponse.json().catch(() => ({}));
      if (!classifyResponse.ok) throw new Error(classification.error || "Impossible d’analyser ce document.");

      if (classification.section === "bank_statements") {
        if (!can("accounting", "create")) {
          throw new Error("Vous n’avez pas l’autorisation d’importer des mouvements bancaires.");
        }
        if (!entitlements.features.bank_import) {
          throw new Error("L’import de relevés bancaires n’est pas inclus dans votre offre.");
        }
        const token = stagePendingBankStatement(file);
        toast.success("Relevé détecté — ouverture de l’import bancaire.", { id: toastId });
        router.push(`${destinationPath("transactions")}?upload=bank-statement&token=${encodeURIComponent(token)}`);
        return;
      }

      if (!can("document", "create")) {
        throw new Error("Vous n’avez pas l’autorisation d’importer des documents.");
      }

      const targetSection = classification.section === "expense_notes" ? "expense_notes" : "purchases";
      const uploadForm = new FormData();
      uploadForm.set("file", file);
      uploadForm.set("upload_source", "topbar");
      if (dossierId) uploadForm.set("dossier_id", dossierId);
      const uploadResponse = await fetch(
        targetSection === "expense_notes" ? "/api/ocr/expense-notes" : "/api/ocr/purchases",
        { method: "POST", body: uploadForm },
      );
      const result = await uploadResponse.json().catch(() => ({}));
      if (!uploadResponse.ok) throw new Error(result.error || "Impossible d’importer ce document.");

      if (result.quarantined) {
        document.dispatchEvent(new CustomEvent("mohasib:document-uploaded", { detail: { section: "unclassified" } }));
        toast.success("Document signalé — vérifiez-le dans Documents à classer.", { id: toastId });
        router.push(destinationPath("documents-a-classer"));
      } else if (targetSection === "expense_notes") {
        document.dispatchEvent(new CustomEvent("mohasib:document-uploaded", { detail: { section: "expense_notes" } }));
        toast.success("Justificatif ajouté aux Notes de frais.", { id: toastId });
        router.push(destinationPath("notes-de-frais"));
      } else {
        document.dispatchEvent(new CustomEvent("mohasib:document-uploaded", { detail: { section: "purchases" } }));
        toast.success("Facture fournisseur ajoutée aux Achats.", { id: toastId });
        router.push(destinationPath("achats"));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Impossible d’importer ce document.", { id: toastId, duration: 5000 });
    } finally {
      setDocumentUploading(false);
      if (documentInputRef.current) documentInputRef.current.value = "";
    }
  }

  return (
    <>
      <header
        ref={rootRef}
        className="app-topbar pointer-events-auto fixed z-50 flex items-center gap-2 px-4 transition-[left] duration-200 sm:gap-4 md:pl-0 md:pr-2"
      >
      <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-1.5">
        {companyName && !guestMode && (
          <CompanySwitcher
            companyName={companyName}
            companyItems={companyItems}
            settingsHref={companySettingsHref}
          />
        )}

        <div className="min-w-0 md:relative md:w-[560px]">
          {renderSearchField(false)}

          <button
            type="button"
            onClick={() => {
              setSearchOpen((open) => !open);
              setSidePanel(null);
            }}
            title="Rechercher"
            aria-label="Rechercher dans Mohasib"
            aria-expanded={searchOpen}
            aria-controls="app-global-search-panel"
            className="ui-control flex h-10 w-10 shrink-0 items-center justify-center transition-colors md:hidden"
          >
            <Search size={20} strokeWidth={1.8} />
          </button>
          {searchOpen && <div id="app-global-search-panel" className={`app-topbar-dropdown absolute inset-x-4 top-[calc(100%+8px)] z-[70] border border-[#DADAD5] bg-white p-2 md:inset-x-0 ${query.trim() ? "" : "md:hidden"}`}>
            {renderSearchField(true)}

            {query.trim() && (
              <div
                id="app-global-search-results"
                className="mt-2 max-h-[min(520px,calc(100dvh-160px))] divide-y divide-[#ECECE8] overflow-y-auto overscroll-contain md:mt-0"
              >
                {matches.length > 0 && (
                  <div className="mb-1">
                    <div className="px-2 py-1 text-[9px] font-bold uppercase tracking-[0.9px] text-[#6B7280]">
                      Navigation
                    </div>
                    {matches.map(({ href, label, icon: Icon }) => (
                      <button
                        key={href}
                        type="button"
                        onClick={() => openResult(href)}
                        className="group/result flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[12.5px] text-[#303644] transition-colors hover:bg-[#F4F3ED]"
                      >
                        <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg border border-[#E5E5E0] bg-[#FAFAF7] text-[#777E8B] transition-colors group-hover/result:border-[#D8C19D] group-hover/result:text-gold">
                          <Icon size={15} />
                        </span>
                        <span className="min-w-0 flex-1 truncate">{label}</span>
                        <ArrowUpRight size={12} className="text-[#B0B4BB] transition-colors group-hover/result:text-gold" />
                      </button>
                    ))}
                  </div>
                )}

                {Array.from(groupedRecordMatches.entries()).map(([kind, results]) => {
                  const { label: groupLabel, icon: Icon } = SEARCH_KIND_META[kind];
                  return (
                    <div key={kind} className="mb-1 pt-1 first:pt-0">
                      <div className="px-2 py-1 text-[9px] font-bold uppercase tracking-[0.9px] text-[#6B7280]">
                        {groupLabel}
                      </div>
                      {results.map((result) => (
                        <button
                          key={`${result.kind}-${result.id}`}
                          type="button"
                          onClick={() => openResult(result.href)}
                          className="group/result flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors hover:bg-[#F4F3ED]"
                        >
                          <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg border border-[#E5E5E0] bg-[#FAFAF7] text-[#777E8B] transition-colors group-hover/result:border-[#D8C19D] group-hover/result:text-gold">
                            <Icon size={16} />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12.5px] font-medium text-[#303644]">{result.label}</span>
                            <span className="block truncate text-[10.5px] text-[#8A909B]">{result.description}</span>
                          </span>
                          <ArrowUpRight size={12} className="flex-shrink-0 text-[#B0B4BB] transition-colors group-hover/result:text-gold" />
                        </button>
                      ))}
                    </div>
                  );
                })}

                {recordSearchLoading && (
                  <div className="flex items-center justify-center gap-2 px-3 py-3 text-[11.5px] text-[#8A909B]">
                    <Loader2 size={13} className="animate-spin text-gold" />
                    Recherche dans vos données…
                  </div>
                )}

                {!recordSearchLoading && recordSearchFailed && (
                  <div className="px-3 py-3 text-center text-[11.5px] text-[#8A909B]">
                    La recherche dans les données est momentanément indisponible.
                  </div>
                )}

                {!recordSearchLoading && !recordSearchFailed && matches.length === 0 && recordMatches.length === 0 && (
                  searchRecords && query.trim().length < 2 ? (
                    <div className="px-3 py-4 text-center text-[11.5px] text-[#8A909B]">
                      Saisissez au moins 2 caractères.
                    </div>
                  ) : (
                    <div className="px-3 py-4 text-center text-[11.5px] text-[#8A909B]">
                      Aucun résultat pour « {query.trim()} »
                    </div>
                  )
                )}
              </div>
            )}
          </div>}
        </div>

        {primaryNav.length > 0 && (
          <nav className="hidden h-14 flex-shrink-0 items-center gap-1.5 md:flex" aria-label="Navigation principale">
            {primaryNav.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={item.active ? "page" : undefined}
                className={`ui-control flex h-9 items-center justify-center rounded-md border px-3 text-[12.5px] font-semibold transition-colors ${
                  item.active
                    ? "border-black/10 bg-white/70 text-[#111621] shadow-sm"
                    : "border-transparent text-[#4B5563] hover:border-black/10 hover:bg-white/60 hover:text-[#111621]"
                }`}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        )}
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            title="Ouvrir le menu"
            aria-label="Ouvrir le menu"
            className="flex h-10 w-10 flex-shrink-0 items-center justify-center border border-transparent text-[#374151] transition-colors hover:border-black/10 hover:bg-white/60 hover:text-gold md:hidden"
          >
            <RiMenuLine size={20} />
          </button>
        )}
      </div>

      <div className="ml-auto flex flex-shrink-0 items-center gap-1 empty:hidden">
        {userId && !guestMode && !invoicingOnly && (
          <>
            {QUICK_UPLOAD_ENABLED && (
              <>
                <input
                  ref={documentInputRef}
                  type="file"
                  accept=".pdf,.csv,.xls,.xlsx,image/jpeg,image/png,image/gif,image/webp"
                  className="sr-only"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void uploadDocument(file);
                  }}
                />
                <button
                  type="button"
                  onClick={() => documentInputRef.current?.click()}
                  disabled={documentUploading}
                  className="ui-control relative flex h-10 w-10 items-center justify-center border border-transparent bg-gold/[0.08] text-[#777E8B] transition-colors hover:border-[#D8C19D] hover:bg-gold/[0.14] hover:text-gold disabled:cursor-wait disabled:opacity-70"
                  title="Importer un document"
                  aria-label={documentUploading ? "Analyse du document en cours" : "Importer un document"}
                >
                  {documentUploading ? <Loader2 size={20} className="animate-spin text-gold" /> : <RiUpload2Fill size={20} />}
                </button>
              </>
            )}

          </>
        )}

        {userId && !guestMode && can("invoice", "read") && can("invoice", "create") && (
          <DropdownMenu
            button={{
              label: "Actions rapides",
              tooltip: "Actions rapides",
              isIconOnly: true,
              variant: "ghost",
              icon: <Icon icon={Plus} size="lg" aria-hidden="true" />,
              className: "app-topbar-icon-action h-10 w-10 shrink-0",
            }}
            hasChevron={false}
            alignment="end"
            items={quickActions.map(({ label, icon, href }) => ({
              label, icon, onClick: () => router.push(href),
            }))}
          />
        )}
        {userId && !guestMode && (
          <SupportTicketTrigger open={sidePanel === "help"} onToggle={() => toggleSidePanel("help")} />
        )}
        {userId && (
          <NotificationBell
            userId={userId}
            open={sidePanel === "notifications"}
            onToggle={() => toggleSidePanel("notifications")}
          />
        )}
        {userId && !guestMode && onSignOut && (
          <SidebarAccountMenu
            variant="topbar"
            userName={userName}
            userEmail={userEmail}
            roleLabel={roleLabel}
            settingsHref={settingsHref}
            dossiersHref={dossiersHref}
            onSignOut={onSignOut}
          />
        )}

        {guestMode ? (
          <>
            <a
              href="tel:+212670101952"
              className="inline-flex h-11 flex-shrink-0 items-center justify-center gap-[7px] text-[13px] font-semibold text-[#374151] transition-colors hover:text-gold focus-visible:text-gold"
              aria-label="Appeler le 06 70 10 19 52"
            >
              <RiPhoneFill size={18} aria-hidden="true" />
              <span className="hidden lg:inline">06 70 10 19 52</span>
            </a>
            <Link
              href={appUrl("/connexion")}
              data-guest-sign-in
              className="ml-1 inline-flex h-11 flex-shrink-0 items-center justify-center gap-[7px] text-[14px] font-semibold text-[#374151] transition-colors hover:text-gold focus-visible:text-gold sm:ml-3"
            >
              <RiLockFill size={17} aria-hidden="true" />
              Se connecter
            </Link>
          </>
        ) : null}
      </div>
      </header>

      {userId && !guestMode && (
        <SupportTicketButton dossierId={dossierId} userEmail={userEmail} open={sidePanel === "help"}
          onClose={() => closeSidePanel("mohasib-help-dock")} />
      )}
      {sidePanel === "notifications" && <NotificationsDock onClose={() => closeSidePanel("mohasib-notifications-dock")} />}
    </>
  );
}
