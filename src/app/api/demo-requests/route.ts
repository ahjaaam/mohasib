import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { checkRateLimit, getClientIp, tooManyRequests } from "@/lib/rate-limit";

const schema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.email().max(254),
  company: z.string().trim().max(160).default(""),
  jobTitle: z.string().trim().max(120).default(""),
  countryCode: z.enum(["+212", "+33", "+32", "+41", "+1"]),
  phone: z.string().trim().max(30).regex(/^[\d\s()+.\-]*$/).default(""),
  need: z.enum(["Découvrir Mohasib", "Facturation et suivi des paiements", "Dépenses et préparation comptable", "Assistant IA", "Offre sur mesure"]),
  message: z.string().trim().max(3000).default(""),
  website: z.string().max(300).default(""),
});

export async function POST(request: NextRequest) {
  try {
    const limit = await checkRateLimit(getClientIp(request), "demo-requests", { maxAttempts: 5, windowMs: 60 * 60_000, blockMs: 60 * 60_000 });
    if (!limit.allowed) return tooManyRequests(limit, 5, "Trop de demandes. Veuillez réessayer dans une heure.");
    const result = schema.safeParse(await request.json().catch(() => null));
    if (!result.success) return NextResponse.json({ error: "Veuillez vérifier les champs du formulaire." }, { status: 422 });
    const data = result.data;
    if (data.website) return NextResponse.json({ ok: true });
    const { error } = await createAdminClient().from("demo_requests").insert({
      nom: `${data.firstName} ${data.lastName}`,
      email: data.email.toLowerCase(),
      telephone: data.phone ? `${data.countryCode} ${data.phone}` : null,
      entreprise: data.company || null,
      besoin: [data.need, data.jobTitle && `Fonction : ${data.jobTitle}`, data.message].filter(Boolean).join("\n\n"),
    });
    if (error) {
      console.error("[demo-requests] Save failed", error.code);
      return NextResponse.json({ error: "Votre demande n’a pas pu être enregistrée. Veuillez réessayer." }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Le service est momentanément indisponible. Veuillez réessayer." }, { status: 503 });
  }
}
