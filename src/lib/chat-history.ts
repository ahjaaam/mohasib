export type ChatConversation = {
  id: string;
  title: string;
  updated_at: string;
};

export async function fetchChatConversations(signal?: AbortSignal): Promise<ChatConversation[]> {
  const response = await fetch("/api/chat/history", { cache: "no-store", signal });
  if (!response.ok) throw new Error("Impossible de charger l’historique.");
  const payload: { conversations?: ChatConversation[] } = await response.json();
  return payload.conversations ?? [];
}
