import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { listWorkflowActions } from "@/lib/chat-workflows.server";
import type { WorkflowAction } from "@/lib/chat-workflows";

export async function GET(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const conversationId = request.nextUrl.searchParams.get("id");
  if (conversationId) {
    const { data, error } = await supabase
      .from("chat_messages")
      .select("role, content, created_at")
      .eq("conversation_id", conversationId)
      .eq("user_id", user.id)
      .order("created_at", { ascending: true });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const messages: Array<{ role: string; content: string; created_at: string; actions?: WorkflowAction[] }> = data ?? [];
    try {
      const actions = await listWorkflowActions(conversationId, request.nextUrl.searchParams.get("dossier_id"));
      for (const action of actions) {
        let index = messages.findIndex((message) => message.role === "assistant" && message.created_at >= action.created_at);
        if (index < 0) {
          messages.push({ role: "assistant", content: "Aperçu préparé dans cette conversation.", created_at: action.created_at });
          index = messages.length - 1;
        }
        messages[index].actions = [...(messages[index].actions ?? []), action];
      }
    } catch { /* Reading existing conversations remains possible before the actions migration. */ }
    return NextResponse.json({ messages }, { headers: { "Cache-Control": "private, no-store" } });
  }

  const { data, error } = await supabase
    .from("chat_conversations")
    .select("id, title, updated_at")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false })
    .limit(50);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ conversations: data ?? [] });
}

export async function DELETE(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const conversationId = request.nextUrl.searchParams.get("id");
  let query = supabase.from("chat_conversations").delete().eq("user_id", user.id);
  if (conversationId) query = query.eq("id", conversationId);

  const { error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}

export async function PATCH(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => null) as { id?: string; title?: string } | null;
  const title = typeof body?.title === "string" ? body.title.trim().slice(0, 80) : "";
  if (!body?.id || !title) return NextResponse.json({ error: "Titre invalide" }, { status: 400 });

  const { error } = await supabase
    .from("chat_conversations")
    .update({ title })
    .eq("id", body.id)
    .eq("user_id", user.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, title });
}
