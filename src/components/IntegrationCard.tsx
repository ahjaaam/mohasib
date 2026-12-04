import type { ReactNode } from "react";
import { Card } from "@astryxdesign/core/Card";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";

export type IntegrationState = "connected" | "disconnected" | "pending" | "unavailable" | "reconnect";

const stateLabels: Record<IntegrationState, string> = {
  connected: "Connecté",
  disconnected: "Non connecté",
  pending: "Vérification…",
  unavailable: "Indisponible",
  reconnect: "À reconnecter",
};

export function IntegrationStatus({ state }: { state: IntegrationState }) {
  return (
    <HStack vAlign="center" gap={1}>
      <Icon
        icon={state === "connected" ? "success" : state === "reconnect" || state === "unavailable" ? "warning" : "clock"}
        color={state === "connected" ? "success" : state === "reconnect" || state === "unavailable" ? "warning" : "secondary"}
        size="xsm"
      />
      <Text type="supporting">{stateLabels[state]}</Text>
    </HStack>
  );
}

export default function IntegrationCard({ name, icon, description, state, children }: {
  name: string;
  icon: ReactNode;
  description: string;
  state: IntegrationState;
  children?: ReactNode;
}) {
  return (
    <Card height="100%" className="min-w-0">
      <VStack gap={3} height="100%" vAlign="between">
        <VStack gap={2}>
          <HStack gap={2} vAlign="center">
            <HStack className="page-title-icon shrink-0" hAlign="center" vAlign="center">{icon}</HStack>
            <VStack gap={0.5}>
              <Heading level={2} weight="semibold" className="text-base">{name}</Heading>
              <IntegrationStatus state={state} />
            </VStack>
          </HStack>
          <Text as="p" type="supporting">{description}</Text>
        </VStack>
        {children}
      </VStack>
    </Card>
  );
}
