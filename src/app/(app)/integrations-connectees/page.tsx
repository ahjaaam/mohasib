import { VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import AccessRestricted from "@/components/AccessRestricted";
import { loadWorkspaceSettings } from "@/lib/workspace-settings.server";
import IntegrationsTab from "../settings/IntegrationsTab";
import IntegrationsPageHeader from "./IntegrationsPageHeader";

export default async function WorkspaceIntegrationsPage() {
  const result = await loadWorkspaceSettings();
  if (result.status === 401 || result.status === 403) {
    return <AccessRestricted backHref="/tableau-de-bord" />;
  }

  return (
    <VStack as="section" gap={5} className="min-w-0">
      <IntegrationsPageHeader />
      {result.status === 500 ? (
        <Text as="p" role="alert">Impossible de charger les intégrations. Rechargez la page ou vérifiez l’accès du compte.</Text>
      ) : (
        <IntegrationsTab company={result.settings.company} showGoogleBusiness />
      )}
    </VStack>
  );
}
