import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ count: 0 }, { status: 401 });

  const unread = () => supabase.from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", user.id)
    .eq("is_read", false)
    .eq("is_dismissed", false)
    .neq("type", "attention_action");

  const [all, unseen] = await Promise.all([unread(), unread().is("seen_at", null)]);
  if (all.error || unseen.error) return NextResponse.json({ error: "notifications_unavailable" }, { status: 500 });
  return NextResponse.json({ count: unseen.count ?? 0, unreadCount: all.count ?? 0 });
}
