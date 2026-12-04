"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "@astryxdesign/core/Button";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading } from "@astryxdesign/core/Text";
import { X } from "lucide-react";

export default function WorkspaceSidePanel({ id, title, controls, onClose, children }: {
  id: string;
  title: string;
  controls?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeRef.current?.focus();
  }, []);

  return (
    <VStack as="aside" id={id} aria-labelledby={`${id}-title`}
      className="mohasib-side-card fixed bottom-[calc(56px+env(safe-area-inset-bottom))] right-0 top-20 z-[80] w-full overflow-hidden text-astryx-text sm:w-[400px] md:bottom-[14px] md:right-[14px]">
      <VStack as="header" gap={2} paddingInline={4} paddingBlock={3} className="shrink-0 border-b border-astryx-border">
        <HStack hAlign="between" vAlign="center" gap={2}>
          <Heading id={`${id}-title`} level={5} accessibilityLevel={2}>{title}</Heading>
          <Button ref={closeRef} variant="ghost" size="sm" isIconOnly icon={<X size={14} />} label={`Fermer « ${title} »`} onClick={onClose} />
        </HStack>
        {controls}
      </VStack>
      <VStack className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</VStack>
    </VStack>
  );
}
