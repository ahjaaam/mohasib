import { beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../../../lib/supabase/server", () => ({ createClient: vi.fn() }));
import { createClient } from "../../../lib/supabase/server";
import { addDashboardTask, setDashboardTaskCompleted } from "./task-actions";

const input = { id: "0a12ab12-1234-4123-8123-123456789012", title: "Relancer le client", description: "Appeler demain", due_date: null };
beforeEach(() => vi.resetAllMocks());

it("rejects invalid task names and impossible dates before database access", async () => {
  expect(await addDashboardTask({ ...input, title: "  " })).toHaveProperty("error");
  expect(await addDashboardTask({ ...input, due_date: "2026-02-30" })).toHaveProperty("error");
  expect(await setDashboardTaskCompleted("invalid", true)).toHaveProperty("error");
  expect(createClient).not.toHaveBeenCalled();
});

it("rejects anonymous mutations", async () => {
  const from = vi.fn();
  vi.mocked(createClient).mockResolvedValue({ auth: { getUser: async () => ({ data: { user: null } }) }, from } as never);
  expect(await addDashboardTask(input)).toHaveProperty("error");
  expect(await setDashboardTaskCompleted(input.id, true)).toHaveProperty("error");
  expect(from).not.toHaveBeenCalled();
});

it("binds creation to the authenticated user and trims input", async () => {
  const insert = vi.fn().mockResolvedValue({ error: null });
  vi.mocked(createClient).mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "self" } } }) }, from: () => ({ insert }) } as never);
  expect(await addDashboardTask({ ...input, title: "  Relancer le client  ", user_id: "someone-else" } as typeof input)).toEqual({ success: true });
  expect(insert).toHaveBeenCalledWith({ ...input, user_id: "self" });
});

it("scopes completion to the authenticated user and reports missing tasks", async () => {
  const query = { eq: vi.fn(), select: vi.fn(), maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }) };
  query.eq.mockReturnValue(query); query.select.mockReturnValue(query);
  const update = vi.fn().mockReturnValue(query);
  vi.mocked(createClient).mockResolvedValue({ auth: { getUser: async () => ({ data: { user: { id: "self" } } }) }, from: () => ({ update }) } as never);
  expect(await setDashboardTaskCompleted(input.id, true)).toHaveProperty("error");
  expect(query.eq).toHaveBeenCalledWith("user_id", "self");
  expect(query.eq).toHaveBeenCalledWith("id", input.id);
  query.maybeSingle.mockResolvedValue({ data: { id: input.id }, error: null } as never);
  expect(await setDashboardTaskCompleted(input.id, false)).toEqual({ success: true });
  expect(update).toHaveBeenLastCalledWith({ completed_at: null });
});
