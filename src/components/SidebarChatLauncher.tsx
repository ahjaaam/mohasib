"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { Button } from "@astryxdesign/core/Button";
import { Divider } from "@astryxdesign/core/Divider";
import { VStack } from "@astryxdesign/core/VStack";
import SidebarChatPanel from "@/components/SidebarChatPanel";

type PromptRequest = NonNullable<ComponentProps<typeof SidebarChatPanel>["initialPromptRequest"]>;
type OpenChatDetail = Partial<Omit<PromptRequest, "id">> & { trigger?: HTMLElement | null };

export default function SidebarChatLauncher({ dossierId, userName, showLauncher = true }: {
  dossierId?: string;
  userName?: string | null;
  showLauncher?: boolean;
}) {
  const [state, setState] = useState<"closed" | "open" | "minimized">("closed");
  const [promptRequest, setPromptRequest] = useState<PromptRequest | null>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const promptSequence = useRef(0);
  const open = state === "open";

  useEffect(() => {
    function openChat(event: Event) {
      const detail = (event as CustomEvent<OpenChatDetail>).detail;
      const prompt = detail?.prompt?.trim();
      if (!prompt) return;
      const attachments = Array.isArray(detail.attachments)
        ? detail.attachments.filter(file => file instanceof File).slice(0, 3)
        : undefined;
      const mentions = Array.isArray(detail.mentions) ? detail.mentions.slice(0, 8) : undefined;
      const trigger = detail.trigger ?? document.activeElement;
      returnFocusRef.current = trigger instanceof HTMLElement ? trigger : null;
      setPromptRequest({ id: ++promptSequence.current, prompt, attachments, mentions });
      setState("open");
    }
    document.addEventListener("mohasib:open-chat", openChat);
    return () => document.removeEventListener("mohasib:open-chat", openChat);
  }, []);

  function hide(next: "closed" | "minimized") {
    setState(next);
    if (next === "closed") setPromptRequest(null);
    const trigger = returnFocusRef.current;
    (trigger?.isConnected ? trigger : launcherRef.current)?.focus();
  }

  return (
    <>
      {showLauncher && (
        <VStack gap={2} hAlign="center" paddingBlockEnd={2} className="shrink-0">
          <Divider className="max-w-8 [--color-border:var(--color-workspace-navigation-border)]" />
          <Button
            ref={launcherRef}
            label={open ? "Réduire la discussion" : state === "minimized" ? "Rouvrir la discussion" : "Ouvrir la boîte de discussion"}
            tooltip="Mohasib Agent"
            variant="ghost"
            isIconOnly
            icon={<VStack as="span" aria-hidden="true" className="sidebar-chat-logo size-6 shrink-0" />}
            aria-expanded={open}
            aria-controls={state !== "closed" ? "mohasib-floating-chat" : undefined}
            className="sidebar-chat-launcher !h-12 !w-12 !p-1 shrink-0"
            onClick={() => {
              returnFocusRef.current = launcherRef.current;
              setState(open ? "minimized" : "open");
            }}
          />
        </VStack>
      )}
      {state !== "closed" && createPortal(
        <SidebarChatPanel
          key={promptRequest?.id ?? "launcher"}
          dossierId={dossierId}
          userName={userName}
          initialPromptRequest={promptRequest}
          minimized={!open}
          onMinimize={() => hide("minimized")}
          onClose={() => hide("closed")}
        />,
        document.body,
      )}
    </>
  );
}
