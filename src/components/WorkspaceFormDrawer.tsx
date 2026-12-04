"use client";

import type { ReactNode } from "react";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { Layout, LayoutContent } from "@astryxdesign/core/Layout";

interface Props {
  title: string;
  subtitle?: string;
  open: boolean;
  saving: boolean;
  onClose: () => void;
  children: ReactNode;
}

export default function WorkspaceFormDrawer({ title, subtitle, open, saving, onClose, children }: Props) {
  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && !saving) onClose();
  }

  return (
    <Drawer
      isOpen={open}
      onOpenChange={handleOpenChange}
      label={title}
      purpose="form"
      width="min(80ch, 90dvw)"
      experimental={{ isFullWidthOnMobile: true }}
    >
      <Layout
        header={<DrawerHeader title={title} subtitle={subtitle} onOpenChange={saving ? undefined : handleOpenChange} hasDivider />}
        content={<LayoutContent>{children}</LayoutContent>}
      />
    </Drawer>
  );
}
