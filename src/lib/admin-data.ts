import "server-only";
import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireAdmin } from "@/lib/admin-auth";

export async function adminContext() {
  const user = await requireAdmin();
  return { user, admin: createAdminClient() };
}

export type AdminNavigationCounts = Partial<Record<
  "signups" | "requests" | "support" | "waitlist" | "demos",
  number
>>;

export async function adminNavigationCounts(): Promise<AdminNavigationCounts> {
  const admin = createAdminClient();
  const [signups, upgrades, customRequests, support, waitlist, demos] = await Promise.all([
    admin
      .from("fiduciaire_waitlist")
      .select("id", { count: "exact", head: true })
      .eq("request_kind", "signup")
      .eq("status", "pending"),
    admin
      .from("upgrade_requests")
      .select("id", { count: "exact", head: true })
      .eq("status", "nouveau"),
    admin
      .from("custom_requests")
      .select("id", { count: "exact", head: true })
      .eq("status", "nouveau"),
    admin
      .from("support_tickets")
      .select("id", { count: "exact", head: true })
      .eq("status", "nouveau"),
    admin
      .from("fiduciaire_waitlist")
      .select("id", { count: "exact", head: true })
      .eq("request_kind", "demo")
      .eq("status", "pending"),
    admin.from("demo_requests").select("id", { count: "exact", head: true }).eq("status", "nouveau"),
  ]);

  if ([signups, upgrades, customRequests, support, waitlist, demos].some(result => result.error)) throw new Error("Compteurs administratifs indisponibles.");
  return {
    demos: demos.count ?? 0,
    signups: signups.count ?? 0,
    requests: (upgrades.count ?? 0) + (customRequests.count ?? 0),
    support: support.count ?? 0,
    waitlist: waitlist.count ?? 0,
  };
}

export async function authUserMap() {
  const admin = createAdminClient();
  const users = new Map<string, User>();
  for (let page = 1; ; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 500 });
    if (error) throw new Error("Impossible de charger les utilisateurs.");
    (data.users as User[]).forEach(user => users.set(user.id, user));
    if (data.users.length < 500) break;
  }
  return users;
}

export function accountStatus(company: Record<string, unknown>) {
  if (company.lifecycle_stage === "archived") return "archived";
  if (company.is_suspended) return "suspended";
  if (company.subscription_status) return String(company.subscription_status);
  const trialEnd = company.trial_ends_at ? new Date(String(company.trial_ends_at)) : null;
  return trialEnd && trialEnd >= new Date() ? "trial" : "expired";
}

export function formatDate(value?: string | null) {
  return value ? new Intl.DateTimeFormat("fr-MA", { dateStyle: "medium", timeZone: "Africa/Casablanca" }).format(new Date(value)) : "—";
}

export function formatMoney(value?: number | null) {
  return new Intl.NumberFormat("fr-MA", { style: "currency", currency: "MAD", maximumFractionDigits: 0 }).format(value ?? 0);
}

export function csvResponse(rows: Record<string, unknown>[], filename: string) {
  const headers = [...new Set(rows.flatMap(row => Object.keys(row)))];
  const cell = (value: unknown) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const csv = [headers.map(cell).join(","), ...rows.map(row => headers.map(header => cell(row[header])).join(","))].join("\n");
  return new Response(`\uFEFF${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    },
  });
}
