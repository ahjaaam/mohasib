"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { AlertTriangle, Bell, Loader2, Megaphone, Users } from "lucide-react";
import toast from "react-hot-toast";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import { Icon } from "@astryxdesign/core/Icon";
import WorkspaceSidePanel from "./WorkspaceSidePanel";
import { openNotificationInbox, markRead, type Notification } from "@/lib/notifications/actions";

const filters = [
  { key: "all", label: "Toutes" },
  { key: "unread", label: "Non lues" },
] as const;

function relativeDate(value: string) {
  const elapsed = Math.max(0, Date.now() - new Date(value).getTime());
  if (elapsed < 60_000) return "À l’instant";
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)} min`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)} h`;
  if (elapsed < 604_800_000) return `${Math.floor(elapsed / 86_400_000)} j`;
  return new Date(value).toLocaleDateString("fr-MA", { day: "numeric", month: "short", year: "numeric" });
}

export default function NotificationsDock({ onClose }: { onClose: () => void }) {
  const [notifications, setNotifications] = useState<Notification[] | null>(null);
  const [filter, setFilter] = useState<"all" | "unread">("all");
  const [loadFailed, setLoadFailed] = useState(false);
  const [, startTransition] = useTransition();
  const pendingReads = useRef(new Set<string>());
  const filterRef = useRef<HTMLDivElement>(null);
  const focusFilter = () => filterRef.current?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"], input:checked')?.focus();

  useEffect(() => {
    let active = true;
    void openNotificationInbox()
      .then((items) => {
        if (active) setNotifications(items);
        document.dispatchEvent(new Event("mohasib:notifications-updated"));
      })
      .catch(() => {
        if (active) setLoadFailed(true);
        document.dispatchEvent(new Event("mohasib:notifications-updated"));
      });
    return () => { active = false; };
  }, []);

  const unread = notifications?.filter((notification) => !notification.is_read) ?? [];
  const visible = filter === "unread" ? unread : notifications ?? [];

  function openNotification(notification: Notification, clicked: boolean, row: HTMLElement) {
    if (pendingReads.current.has(notification.id)) return;
    pendingReads.current.add(notification.id);
    startTransition(async () => {
      try {
        await markRead(notification.id, clicked);
        if (!notification.is_read) {
          if (document.activeElement === row && (!clicked || filter === "unread")) {
            focusFilter();
          }
          setNotifications((current) => current?.map((item) =>
            item.id === notification.id ? { ...item, is_read: true } : item
          ) ?? null);
          document.dispatchEvent(new Event("mohasib:notifications-updated"));
        }
      } catch {
        toast.error("Impossible de mettre à jour cette notification.");
      } finally {
        pendingReads.current.delete(notification.id);
      }
    });
  }

  return (
    <WorkspaceSidePanel id="mohasib-notifications-dock" title="Notifications" onClose={onClose} controls={
      <VStack ref={filterRef}>
        <SegmentedControl label="Filtrer les notifications" value={filter} onChange={value => setFilter(value === "unread" ? "unread" : "all")} size="sm" layout="fill">
          {filters.map(({ key, label }) => <SegmentedControlItem key={key} value={key} label={label} />)}
        </SegmentedControl>
      </VStack>
    }>
        {loadFailed ? (
          <p role="status" className="grid place-items-center gap-2 px-6 py-12 text-center text-sm text-astryx-secondary">
            <AlertTriangle size={22} aria-hidden="true" />
            Impossible de charger les notifications.
          </p>
        ) : !notifications ? (
          <p role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-astryx-secondary">
            <Loader2 size={16} aria-hidden="true" className="animate-spin" />
            Chargement…
          </p>
        ) : visible.length === 0 ? (
          <p role="status" className="grid place-items-center gap-2 px-6 py-12 text-center text-sm text-astryx-secondary">
            <Bell size={24} aria-hidden="true" />
            {filter === "unread" ? "Aucune notification non lue" : "Aucune notification pour le moment"}
          </p>
        ) : (
          <ul className="space-y-0.5 px-2 py-2">
            {visible.map((notification) => {
              const rowIcon = notification.priority === "high" ? AlertTriangle
                : notification.type.startsWith("admin_") ? Megaphone
                  : notification.type === "team_flag" ? Users : Bell;
              const rowClass = `flex w-full items-start gap-3 rounded-xl px-3 py-3 text-left ${notification.is_read ? "" : "bg-settings-sidebar"}`;
              const interactiveClass = `${rowClass} transition-colors hover:bg-astryx-hover focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold`;
              const content = (
                <>
                  <HStack aria-hidden="true" vAlign="center" hAlign="center"
                    className="size-10 shrink-0 rounded-full bg-settings-sidebar text-gold-dark">
                    <Icon icon={rowIcon} size="md" />
                  </HStack>
                  <VStack gap={0.5} className="min-w-0 flex-1 break-words">
                    <Text type="label" weight="semibold">{notification.title}</Text>
                    {notification.message && <Text type="supporting" className="whitespace-pre-line">{notification.message}</Text>}
                    <time className="text-xs text-astryx-secondary" dateTime={notification.created_at}>
                      {relativeDate(notification.created_at)}
                    </time>
                    {!notification.is_read && <Text className="sr-only">Non lue</Text>}
                  </VStack>
                </>
              );

              return (
                <li key={notification.id}>
                  {notification.link ? (
                    <Link
                      href={notification.link}
                      prefetch={false}
                      onClick={(event) => openNotification(notification, true, event.currentTarget)}
                      onNavigate={onClose}
                      className={interactiveClass}
                    >
                      {content}
                    </Link>
                  ) : notification.is_read ? (
                    <HStack className={rowClass}>{content}</HStack>
                  ) : (
                    <button
                      type="button"
                      onClick={(event) => openNotification(notification, false, event.currentTarget)}
                      className={interactiveClass}
                    >
                      {content}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
    </WorkspaceSidePanel>
  );
}
