import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { onboardingProgressSchema } from "@/lib/onboarding";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, getClientIp, tooManyRequests } from "@/lib/rate-limit";

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return new NextResponse(null, { status: 403 });
  if (Number(request.headers.get("content-length")) > 16_384) return new NextResponse(null, { status: 413 });
  try {
    const limit = await checkRateLimit(getClientIp(request), "onboarding-progress", { maxAttempts: 180, windowMs: 60 * 60_000, blockMs: 60_000 });
    if (!limit.allowed) return tooManyRequests(limit, 180, "Trop de sauvegardes. Réessayez dans un instant.");
    const parsed = onboardingProgressSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: "Informations invalides." }, { status: 422 });
    const { id, token, revision, step, completed, ...profile } = parsed.data;
    const { error } = await createAdminClient().rpc("save_onboarding_progress", {
      p_id: id, p_token_hash: createHash("sha256").update(token).digest("hex"),
      p_revision: revision, p_step: step, p_completed: completed, p_profile: profile,
    });
    if (error) {
      console.error("[onboarding] Progress save failed", error.code);
      return NextResponse.json({ error: "Progression non enregistrée." }, { status: 503 });
    }
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Progression non enregistrée." }, { status: 503 });
  }
}
