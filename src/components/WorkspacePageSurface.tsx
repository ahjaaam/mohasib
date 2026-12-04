"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useWorkspaceAccountId } from "@/hooks/useAccountOwner";
import { workspacePageKey, workspaceRead, workspaceWriteQuiet, setWorkspaceTitle, workspaceHasUnsavedChanges } from "@/lib/workspace-session";

export default function WorkspacePageSurface({
  children,
  leading,
  topBarVisible = true,
}: {
  children: ReactNode;
  leading?: ReactNode;
  topBarVisible?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const account = useWorkspaceAccountId();
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const key = workspacePageKey(account, `${pathname}${query ? `?${query}` : ""}`);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const scrollKey = `${key}\u0000scroll`;
    const previous = workspaceRead(scrollKey, 0);
    let lastScroll = previous;
    let restoring = true;
    let frame = 0;
    const restore = () => {
      if (restoring) {
        element.scrollTop = previous;
      }
      const title = element.querySelector("h1")?.textContent?.trim();
      const isRecord = /\/(?:factures|invoices|devis|avoirs)\/[^/]+/.test(pathname);
      if (title && isRecord) {
        const kind = pathname.includes("/devis/") ? "Devis" : pathname.includes("/avoirs/") ? "Avoir" : "Facture";
        setWorkspaceTitle(key, title.startsWith(kind) ? title : `${kind} · ${title}`);
      }
    };
    restore();
    const observer = new MutationObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(restore); });
    observer.observe(element, { childList: true, subtree: true, characterData: true });
    const save = () => {
      if (!restoring) {
        lastScroll = element.scrollTop;
        workspaceWriteQuiet(scrollKey, lastScroll);
      }
    };
    const interacted = () => { restoring = false; };
    element.addEventListener("scroll", save);
    element.addEventListener("wheel", interacted, { passive: true });
    element.addEventListener("touchstart", interacted, { passive: true });
    element.addEventListener("keydown", interacted);
    element.addEventListener("pointerdown", interacted);
    return () => {
      workspaceWriteQuiet(scrollKey, lastScroll);
      observer.disconnect(); cancelAnimationFrame(frame);
      element.removeEventListener("scroll", save);
      element.removeEventListener("wheel", interacted);
      element.removeEventListener("touchstart", interacted);
      element.removeEventListener("keydown", interacted);
      element.removeEventListener("pointerdown", interacted);
    };
  }, [key, pathname]);
  useEffect(() => {
    const protect = (event: BeforeUnloadEvent) => {
      if (workspaceHasUnsavedChanges(account)) { event.preventDefault(); event.returnValue = ""; }
    };
    window.addEventListener("beforeunload", protect);
    return () => window.removeEventListener("beforeunload", protect);
  }, [account]);
  return (
    <div
      ref={ref}
      data-topbar-visible={topBarVisible ? "" : undefined}
      className="workspace-page-surface page-fade flex flex-1 flex-col overflow-y-auto"
    >
      {leading && <div className="shrink-0">{leading}</div>}
      <div className="workspace-page-content flex-1 px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-5 md:px-workspace-gutter md:pb-[16px]">
        {children}
      </div>
    </div>
  );
}
