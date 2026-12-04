"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { Card } from "@astryxdesign/core/Card";
import { VStack } from "@astryxdesign/core/VStack";
import ChatInterface from "@/app/(app)/chat/ChatInterface";

const splitViewQuery = "(min-width: 64rem)";

function subscribeToSplitView(onChange: () => void) {
  const query = window.matchMedia(splitViewQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function canShowSplitView() {
  return window.matchMedia(splitViewQuery).matches;
}

export default function SidebarChatPanel({ dossierId, userName, initialPromptRequest, minimized, onMinimize, onClose }: {
  dossierId?: string;
  userName?: string | null;
  initialPromptRequest?: React.ComponentProps<typeof ChatInterface>["initialPromptRequest"];
  minimized: boolean;
  onMinimize: () => void;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const supportsSplitView = useSyncExternalStore(subscribeToSplitView, canShowSplitView, () => false);

  useEffect(() => {
    if (!minimized) panelRef.current?.focus();
  }, [minimized]);

  return (
    <VStack vAlign="end" data-visible={minimized ? undefined : "true"}
      className={`sidebar-chat-panel pointer-events-none fixed inset-0 z-[60] ${minimized ? "invisible" : ""}`}>
      <Card padding={0} width="100%" height="100%"
        className="sidebar-chat-panel-surface pointer-events-auto overflow-hidden shadow-xl">
        <VStack ref={panelRef} id="mohasib-floating-chat" role="dialog" aria-label="Discussion avec Mohasib Agent"
          tabIndex={-1} height="100%" className="outline-none"
          onKeyDown={event => {
            if (event.key === "Escape" && !event.defaultPrevented) onMinimize();
          }}>
          <ChatInterface mode="floating" userName={userName} dossierId={dossierId} onClose={onClose}
            expanded={supportsSplitView} initialPromptRequest={initialPromptRequest} />
        </VStack>
      </Card>
    </VStack>
  );
}
