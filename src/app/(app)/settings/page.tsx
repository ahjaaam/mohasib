import { redirect } from "next/navigation";
import { Text } from "@astryxdesign/core/Text";
import AccessRestricted from "@/components/AccessRestricted";
import { loadWorkspaceSettings } from "@/lib/workspace-settings.server";
import { WORKSPACE_INTEGRATIONS_PATH } from "@/lib/workspace-integrations";
import SettingsShell from "./SettingsShell";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { tab, ...params } = await searchParams;
  if (tab === "articles") redirect("/stocks");
  if (tab === "integrations") {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (Array.isArray(value)) value.forEach(item => query.append(key, item));
      else if (value !== undefined) query.append(key, value);
    }
    redirect(query.size ? `${WORKSPACE_INTEGRATIONS_PATH}?${query}` : WORKSPACE_INTEGRATIONS_PATH);
  }
  const result = await loadWorkspaceSettings();
  if (result.status === 401 || result.status === 403) {
    return <AccessRestricted backHref="/tableau-de-bord" />;
  }
  if (result.status === 500) {
    return <Text as="p">Impossible de charger les paramètres de l’entreprise. Rechargez la page ou vérifiez l’accès du compte.</Text>;
  }

  return <SettingsShell {...result.settings} />;
}
