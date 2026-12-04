export type GlobalSearchKind =
  | "client"
  | "invoice"
  | "supplier"
  | "transaction"
  | "document"
  | "dossier";

export type GlobalSearchResult = {
  id: string;
  kind: GlobalSearchKind;
  label: string;
  description: string;
  href: string;
};

export type ChatMention = Pick<GlobalSearchResult, "id" | "kind" | "label" | "description">;
