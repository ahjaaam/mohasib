import "server-only";
import { estimateTokenCost, usageTracker } from "./ai-chat-cost";
// Caller supplies the service-role client only after resolving the authenticated scope.
export function chatTelemetry(db: any, scope: { company_id: string; actor_id: string; conversation_id: string; dossier_id: string | null }, requestId = crypto.randomUUID()) {
  let unavailable = false;
  async function write(table: string, value: Record<string, unknown>, updateId?: string) {
    try {
      const result = updateId ? await db.from(table).update(value).eq("id", updateId) : await db.from(table).insert(value);
      if (result.error) throw result.error;
    } catch {
      if (!unavailable) console.error("[chat] AI measurement storage unavailable; this request may be absent or incomplete in admin reports.");
      unavailable = true;
    }
  }
  return {
    requestId,
    async beginCall(index: number, configuredModel: string) {
      const id = crypto.randomUUID(), started = Date.now(), tracker = usageTracker();
      let model = configuredModel, messageId: string | null = null;
      await write("ai_chat_calls", { id, request_id: requestId, ...scope, call_index: index, model, started_at: new Date(started).toISOString(), status: "running", usage_status: "missing" });
      return {
        observe(event: any) {
          if (event?.type === "message_start") { tracker.observe(event.message?.usage); model = event.message?.model ?? model; messageId = event.message?.id ?? messageId; }
          if (event?.type === "message_delta") tracker.observe(event.usage);
        },
        async finish(message?: any) {
          if (message) { tracker.observe(message.usage); model = message.model ?? model; messageId = message.id ?? messageId; }
          const usageStatus = tracker.status(Boolean(message));
          await write("ai_chat_calls", { model, provider_message_id: messageId, ...tracker.usage, usage_status: usageStatus, ...estimateTokenCost(tracker.usage, model, usageStatus), status: message ? "completed" : "failed", stop_reason: message?.stop_reason ?? null, finished_at: new Date().toISOString(), duration_ms: Math.max(0, Date.now() - started) }, id);
        },
      };
    },
    async tool(tool: string, run: () => Promise<any>, classify: (result: any) => { state: string }) {
      const started = Date.now(), id = crypto.randomUUID();
      try {
        const result = await run();
        await write("ai_chat_tool_events", { id, request_id: requestId, ...scope, started_at: new Date(started).toISOString(), tool, state: classify(result).state, duration_ms: Math.max(0, Date.now() - started), action_id: result?.action?.id ?? null });
        return result;
      } catch (error) {
        await write("ai_chat_tool_events", { id, request_id: requestId, ...scope, started_at: new Date(started).toISOString(), tool, state: "failed", duration_ms: Math.max(0, Date.now() - started) });
        throw error;
      }
    },
  };
}
