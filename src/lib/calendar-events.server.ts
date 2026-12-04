import "server-only";
import type { createAdminClient } from "./supabase/admin";
import type { WorkspaceEventRow } from "./calendar-events";

// Fetch every page before reconciling Google: a truncated snapshot must never
// cause valid exported events to be treated as deleted.
export async function loadWorkspaceCalendarEvents(
  db: ReturnType<typeof createAdminClient>,
  scope: { companyId: string } | { ownerId: string },
  signal?: AbortSignal,
) {
  const rows: WorkspaceEventRow[] = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    let query = db.from("workspace_calendar_events")
      .select("id,title,description,event_date,start_time,end_time,removed_at")
      .is("removed_at", null).order("id").range(offset, offset + size - 1);
    query = "companyId" in scope ? query.eq("company_id", scope.companyId) : query.eq("owner_id", scope.ownerId);
    if (signal) query = query.abortSignal(signal);
    const { data, error } = await query.returns<WorkspaceEventRow[]>();
    if (error || !data) throw error ?? new Error("Calendar events unavailable");
    rows.push(...data);
    if (data.length < size) return rows;
  }
}
