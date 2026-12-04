function normalized(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}
// Narrow server fallback for a bare retry. Requests with changed invoice details
// remain for the assistant to clarify; they must not silently resume a different client.
export function isBareInvoiceRetry(text: string) {
  const value = normalized(text).replace(/[.!?,;:]+/g, " ").replace(/\s+/g, " ").trim();
  return /^(?:(?:ok|oui|please|stp|s il te plait) )?(?:reessaie|reessaye|retente|reprends|reprendre|retry|try again|resume|continue)(?: (?:stp|please|la creation|la facture|cette facture|la meme facture|it|the invoice|the same invoice|s il te plait))?$/.test(value)
    || /^(?:la )?connexion (?:a coupe|est coupee|a ete coupee|est perdue) (?:reprends|reessaie|reessaye)$/.test(value);
}
export function explicitlyRequestsAnotherInvoice(text: string) {
  const value = normalized(text);
  if (/\b(?:ne|pas|sans|not|don t|do not)\b/.test(value)) return false;
  return /\b(?:une? (?:autre|nouvelle|seconde|deuxieme) facture|(?:another|new|second) invoice|(?:copie|duplique) (?:cette|la) facture)\b/.test(value);
}
