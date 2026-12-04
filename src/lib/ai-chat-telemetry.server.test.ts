import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { chatTelemetry } from "./ai-chat-telemetry.server";
const scope = { company_id: "company", actor_id: "actor", conversation_id: "conversation", dossier_id: "dossier" };
function database(fail = false) {
  const rows: Record<string, any[]> = {};
  return { rows, from: (table: string) => ({
    insert: async (data: any) => { if (!fail) (rows[table] ??= []).push(structuredClone(data)); return { error: fail ? {} : null }; },
    update: (data: any) => ({ eq: async (_key: string, id: string) => { const row = rows[table]?.find(r => r.id === id); if (row) Object.assign(row, structuredClone(data)); return { error: fail ? {} : null }; } }),
  }) };
}
describe("server-owned chat measurements", () => {
  it("groups all calls of a turn but keeps provider calls and token costs separate", async () => {
    const db = database(), meter = chatTelemetry(db, scope);
    for (let index = 0; index < 2; index++) {
      const call = await meter.beginCall(index, "claude-sonnet-4-6");
      call.observe({ type: "message_start", message: { id: `msg-${index}`, model: "claude-sonnet-4-6", usage: { input_tokens: 1000, output_tokens: 1 } } });
      await call.finish({ id: `msg-${index}`, model: "claude-sonnet-4-6", usage: { input_tokens: 1000, output_tokens: 100 }, stop_reason: index ? "end_turn" : "tool_use" });
    }
    expect(db.rows.ai_chat_calls).toHaveLength(2);
    expect(new Set(db.rows.ai_chat_calls.map(r => r.request_id)).size).toBe(1);
    expect(db.rows.ai_chat_calls.map(r => r.estimated_cost_usd)).toEqual([.0045, .0045]);
    expect(db.rows.ai_chat_calls[0]).toMatchObject({ ...scope, status: "completed", usage_status: "complete", call_index: 0 });
  });
  it("preserves known billed input when the provider stream fails", async () => {
    const db = database(), call = await chatTelemetry(db, scope).beginCall(0, "claude-sonnet-4-6");
    call.observe({ type: "message_start", message: { usage: { input_tokens: 1000, output_tokens: 1 } } });
    call.observe({ type: "message_delta", usage: { output_tokens: 50 } });
    await call.finish();
    expect(db.rows.ai_chat_calls[0]).toMatchObject({ status: "failed", usage_status: "partial", input_tokens: 1000, output_tokens: 50, estimated_cost_usd: .00375 });
  });
  it("records prepared outcomes, duration and action reference without private tool data", async () => {
    const db = database(), meter = chatTelemetry(db, scope);
    const output = { action: { id: "action" }, recipient: "private@example.com", message: "secret" };
    expect(await meter.tool("prepare_invoice_email", async () => output, () => ({ state: "completed" }))).toBe(output);
    expect(db.rows.ai_chat_tool_events[0]).toMatchObject({ ...scope, tool: "prepare_invoice_email", state: "completed", action_id: "action" });
    expect(JSON.stringify(db.rows)).not.toContain("secret"); expect(JSON.stringify(db.rows)).not.toContain("private@example.com");
  });
  it("records tool failures while preserving the original error", async () => {
    const db = database(), meter = chatTelemetry(db, scope), error = new Error("private database detail");
    await expect(meter.tool("find_clients", async () => { throw error; }, () => ({ state: "completed" }))).rejects.toBe(error);
    expect(db.rows.ai_chat_tool_events[0].state).toBe("failed");
    expect(JSON.stringify(db.rows)).not.toContain("private database detail");
  });
  it("never breaks a business request when measurement storage is unavailable", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const db = database(true), meter = chatTelemetry(db, scope), call = await meter.beginCall(0, "claude-sonnet-4-6");
      await expect(call.finish()).resolves.toBeUndefined();
      await expect(meter.tool("find_clients", async () => ({ clients: [] }), () => ({ state: "completed" }))).resolves.toEqual({ clients: [] });
      expect(log).toHaveBeenCalledTimes(1);
    } finally { log.mockRestore(); }
  });
});
