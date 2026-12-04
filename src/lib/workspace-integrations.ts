export const WORKSPACE_INTEGRATIONS_PATH = "/integrations-connectees";

export function integrationsPath(dossierId?: string | null) {
  return dossierId
    ? `/comptable-pro/dossiers/${dossierId}/parametres?tab=integrations`
    : WORKSPACE_INTEGRATIONS_PATH;
}
