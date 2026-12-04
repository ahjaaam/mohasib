import type { Metadata } from "next";
import ChatInterface from "../chat/ChatInterface";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = {
  title: "Assistant Mohasib",
  description: "Votre assistant comptable, avec l’historique de vos conversations.",
};

export default async function AssistantMohasibPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = user
    ? await supabase.from("users").select("full_name").eq("id", user.id).maybeSingle()
    : { data: null };
  const userName = profile?.full_name ?? user?.user_metadata?.full_name ?? user?.email ?? null;

  return (
    <div className="-m-4 flex h-[calc(100%+32px)] w-[calc(100%+32px)] min-h-0 overflow-hidden md:-mx-[22px] md:-mb-[16px] md:-mt-[18px] md:h-[calc(100%+34px)] md:w-[calc(100%+44px)]">
      <ChatInterface userName={userName} />
    </div>
  );
}
