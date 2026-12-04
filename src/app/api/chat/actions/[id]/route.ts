import { NextRequest } from "next/server";
import { actOnWorkflow, WorkflowError } from "@/lib/chat-workflows.server";
import { checkRateLimit, getClientIp, tooManyRequests } from "@/lib/rate-limit";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return Response.json({ error: "Origine non autorisée." }, { status: 403 });
  const rate = await checkRateLimit(getClientIp(request), "chat/actions", { maxAttempts: 20, windowMs: 60_000, blockMs: 60_000 });
  if (!rate.allowed) return tooManyRequests(rate, 20, "Trop de tentatives. Réessayez dans une minute.");
  try {
    const { id } = await params;
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || !["confirm", "revise", "cancel", "status", "prepare_email", "resume"].includes(body.operation)) return Response.json({ error: "Action invalide." }, { status: 400 });
    const action = await actOnWorkflow(id, String(body.operation), body.input && typeof body.input === "object" ? body.input : {}, request);
    return Response.json({ action }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return Response.json({ error: error instanceof WorkflowError ? error.message : "Cette action n’a pas pu être terminée. Vérifiez son état avant de réessayer." }, { status: error instanceof WorkflowError ? error.status : 503 });
  }
}
