"use client";

import { useEffect, useMemo, useState } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { RiNotification3Fill } from "react-icons/ri";
import { createClient } from "@/lib/supabase/client";
import { ensureAccountingAutomationGuideNotification } from "@/lib/notifications/actions";

export default function NotificationBell({
  userId,
  open,
  onToggle,
}: {
  userId: string;
  open: boolean;
  onToggle: () => void;
}) {
  const [messageCount, setMessageCount] = useState(0);
  const supabase = useMemo(() => createClient(), []);

  useEffect(() => {
    let active = true;
    let countRequest = 0;

    async function loadCount() {
      const request = ++countRequest;
      try {
        const response = await fetch("/api/notifications/count", { cache: "no-store" });
        const payload = response.ok ? await response.json() as { count?: number } : { count: 0 };
        if (active && request === countRequest) setMessageCount(Number(payload.count ?? 0));
      } catch {
        if (active && request === countRequest) setMessageCount(0);
      }
    }

    void loadCount();
    void ensureAccountingAutomationGuideNotification().catch(() => undefined).then(loadCount);
    document.addEventListener("mohasib:notifications-updated", loadCount);
    const channel = supabase
      .channel(`notifications-${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
        () => { void loadCount(); },
      )
      .subscribe();

    return () => {
      active = false;
      document.removeEventListener("mohasib:notifications-updated", loadCount);
      void supabase.removeChannel(channel);
    };
  }, [supabase, userId]);

  const newCount = open ? 0 : messageCount;

  return (
    <button
      type="button"
      onClick={() => {
        if (!open) setMessageCount(0);
        onToggle();
      }}
      className="app-topbar-icon-action ui-control relative flex h-10 w-10 items-center justify-center border transition-colors"
      title="Notifications"
      aria-label={`Notifications${newCount ? `, ${newCount} nouvelle${newCount > 1 ? "s" : ""}` : ""}`}
      aria-expanded={open}
      aria-controls="mohasib-notifications-dock"
    >
      <RiNotification3Fill size={20} />
      {newCount > 0 && (
        <Badge
          aria-hidden="true"
          label={newCount > 99 ? "99+" : newCount}
          className="app-notification-count pointer-events-none absolute end-0 top-0 h-4 min-w-4 justify-center rounded-full px-1 text-xs font-bold leading-none tabular-nums"
        />
      )}
    </button>
  );
}
