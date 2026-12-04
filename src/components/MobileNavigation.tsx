"use client";

import { useEffect, useRef, type ComponentType } from "react";
import Link from "next/link";
import { SettingsLink } from "@/components/SettingsPopupProvider";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, ChevronRight, LogOut, Menu, X } from "lucide-react";
import { VStack } from "@astryxdesign/core/VStack";
import { Heading } from "@astryxdesign/core/Text";
import { currentWorkspaceLink, workspaceLinks, type WorkspaceModule, type WorkspaceSection, WorkspaceSectionLinks } from "@/components/WorkspaceModules";

type DestinationIcon = ComponentType<{ size?: string | number; className?: string }>;
type Destination = { href: string; label: string; icon: DestinationIcon };

export default function MobileNavigation({ items, workspace, onSignOut, sections = [], modules = [], modulePathname, activeModuleId, activePreview, onPreview, onNavigate }: {
  items: Destination[];
  workspace: string;
  onSignOut: () => void;
  sections?: Array<{ href: string; label: string }>;
  modules?: WorkspaceModule[];
  modulePathname?: string;
  activeModuleId?: string;
  activePreview?: WorkspaceSection | null;
  onPreview?: (module: WorkspaceModule, section: WorkspaceSection) => void;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const dialog = useRef<HTMLDialogElement>(null);
  const destinations = items.filter((item, index) => items.findIndex(other => other.href === item.href) === index);
  const current = destinations.filter(item => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const parent = current && pathname !== current.href ? current : undefined;
  const activeModule = modules.find(module => module.id === activeModuleId);
  const currentModuleLink = activeModule && currentWorkspaceLink(activeModule, modulePathname ?? pathname, searchParams);
  const modulePaths = new Set(modules.flatMap(workspaceLinks).map(({ href }) => {
    const [path, params] = href.split("?");
    return new URLSearchParams(params).has("module") ? href : path;
  }));

  function navigate() {
    dialog.current?.close();
    onNavigate?.();
  }

  useEffect(() => { dialog.current?.close(); }, [pathname]);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const close = () => { if (media.matches) dialog.current?.close(); };
    media.addEventListener("change", close);
    return () => media.removeEventListener("change", close);
  }, []);

  return <div className="mobile-navigation md:hidden">
    <div className="flex min-h-14 items-center gap-3 border-b border-[#E8E5DE] bg-white px-4 py-2">
      {parent && <Link href={parent.href} aria-label={`Retour à ${parent.label}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E8E5DE]"><ArrowLeft size={20} /></Link>}
      <div className="min-w-0 flex-1">
        <p className="truncate text-[11px] text-[#737986]">{workspace}</p>
        <p className="truncate text-sm font-semibold text-[#18202F]">{activePreview?.label ?? currentModuleLink?.label ?? current?.label ?? "Mon espace"}</p>
      </div>
      <button type="button" onClick={() => dialog.current?.showModal()} aria-haspopup="dialog" className="flex min-h-11 items-center gap-2 rounded-xl bg-[#F4F1EA] px-4 text-sm font-semibold text-[#18202F]"><Menu size={19} />Menu</button>
    </div>
    {sections.length > 0 && <label className="flex items-center gap-3 border-b border-[#E8E5DE] bg-white px-4 py-2 text-sm text-[#737986]">
      Rubrique
      <select aria-label="Rubrique des paramètres" value={sections.find(item => item.href === `${pathname}?${query}`)?.href ?? sections[0].href} onChange={event => router.push(event.target.value)} className="min-h-11 min-w-0 flex-1 rounded-lg border border-[#E8E5DE] bg-white px-3 text-base text-[#18202F]">
        {sections.map(item => <option key={item.href} value={item.href}>{item.label}</option>)}
      </select>
    </label>}
    <dialog ref={dialog} aria-labelledby="mobile-navigation-title" className="mobile-navigation-dialog" onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="flex items-center justify-between gap-3 border-b border-[#E8E5DE] p-4">
        <div className="min-w-0"><h2 id="mobile-navigation-title" className="text-lg font-semibold">Où souhaitez-vous aller ?</h2><p className="truncate text-sm text-[#737986]">{workspace}</p></div>
        <button type="button" autoFocus onClick={() => dialog.current?.close()} aria-label="Fermer le menu" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#F4F1EA]"><X size={21} /></button>
      </div>
      {modules.map(module => (
        <VStack key={module.id} gap={4} padding={4} paddingInlineStart={5}>
          <Heading level={4}>{module.label}</Heading>
          <WorkspaceSectionLinks module={module} currentHref={!activePreview && module.id === activeModuleId ? currentModuleLink?.href : undefined} preview={activePreview}
            onNavigate={navigate} onPreview={onPreview && (section => {
              dialog.current?.close();
              onPreview(module, section);
            })} />
        </VStack>
      ))}
      <nav aria-label="Navigation mobile" className="space-y-1 p-3">
        {destinations.filter(item => !modulePaths.has(item.href)).map(({ href, label, icon: Icon }) => <SettingsLink key={href} href={href} onClick={navigate} aria-current={!activePreview && !currentModuleLink && current?.href === href ? "page" : undefined} className={`flex min-h-14 items-center gap-3 rounded-xl px-4 text-base ${!activePreview && !currentModuleLink && current?.href === href ? "bg-[#F5EBDD] font-semibold text-[#875C27]" : "text-[#253044]"}`}><Icon size={21} /><span className="flex-1">{label}</span><ChevronRight size={17} /></SettingsLink>)}
      </nav>
      <div className="border-t border-[#E8E5DE] p-3"><button type="button" onClick={() => { dialog.current?.close(); onSignOut(); }} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-4 text-sm text-[#737986]"><LogOut size={19} />Se déconnecter</button></div>
    </dialog>
  </div>;
}
