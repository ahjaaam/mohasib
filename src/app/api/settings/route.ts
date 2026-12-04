import { loadWorkspaceSettings } from "@/lib/workspace-settings.server";

export async function GET() {
  const result = await loadWorkspaceSettings();

  return Response.json(result.settings ?? null, {
    status: result.status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
