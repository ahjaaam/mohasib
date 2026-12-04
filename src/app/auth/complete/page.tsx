import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { needsSocialOnboarding } from "@/lib/social-auth";
import SignupForm from "@/components/SignupForm";

export default async function CompleteSocialSignupPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/connexion");
  if (!needsSocialOnboarding(user)) redirect("/tableau-de-bord");
  return <SignupForm socialProfile={{ email: user.email ?? "", fullName: user.user_metadata.full_name ?? user.user_metadata.name ?? "" }} />;
}
