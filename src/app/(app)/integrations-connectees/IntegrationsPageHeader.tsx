"use client";

import { Plug } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";

export default function IntegrationsPageHeader() {
  return (
    <HStack gap={2} vAlign="center">
      <HStack className="page-title-icon shrink-0" hAlign="center" vAlign="center">
        <Icon icon={Plug} size="md" />
      </HStack>
      <VStack gap={0.5}>
        <Heading level={1} weight="medium" className="text-lg leading-none">Intégrations</Heading>
        <Text type="supporting">Connectez vos applications et gérez vos connexions.</Text>
      </VStack>
    </HStack>
  );
}
