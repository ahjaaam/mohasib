"use client";

import { useState, type FormEvent } from "react";
import { usePathname } from "next/navigation";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Icon } from "@astryxdesign/core/Icon";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Heading, Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import frenchMessages from "@astryxdesign/core/locales/fr-FR.generated.js";
import { CircleHelp, MessageCircle } from "lucide-react";
import WorkspaceSidePanel from "./WorkspaceSidePanel";
import { whatsappUrl } from "@/lib/public-urls";

const subjectLimit = 150;
const messageLimit = 4000;

export function SupportTicketTrigger({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return <Button label="Aide" tooltip="Aide" isIconOnly variant="ghost"
    icon={<Icon icon={CircleHelp} size="lg" aria-hidden="true" />}
    className="app-topbar-icon-action h-10 w-10 shrink-0" onClick={onToggle}
    aria-expanded={open} aria-controls="mohasib-help-dock" />;
}

export default function SupportTicketButton({ dossierId, userEmail, open, onClose }: {
  dossierId?: string;
  userEmail?: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pathname = usePathname();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!subject.trim() || !message.trim() || sending) return;
    setSending(true);
    setSent(false);
    setError(null);
    try {
      const response = await fetch("/api/support/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subject, message, page_url: pathname, dossier_id: dossierId }),
      });
      if (!response.ok) throw new Error();
      setSubject("");
      setMessage("");
      setSent(true);
    } catch {
      setError("Impossible d’envoyer votre demande. Réessayez.");
    } finally {
      setSending(false);
    }
  }

  return (
    <InternationalizationProvider locale="fr-MA" messages={{ "fr-MA": frenchMessages }}>
      {open && <WorkspaceSidePanel id="mohasib-help-dock" title="Aide" onClose={onClose}>
        <VStack gap={4} padding={4}>
          <Card padding={4}>
            <VStack gap={3}>
              <Heading level={6} accessibilityLevel={3}>Ouvrir un ticket</Heading>
              {sent && <Banner status="success" title="Demande envoyée" role="status" />}
              <VStack as="form" gap={4} onSubmit={submit}>
                {userEmail && <Text type="supporting" className="break-words">Compte utilisé · {userEmail}</Text>}
                <TextInput label="Quel problème rencontrez-vous ?" value={subject} onChange={value => {
                  setSent(false);
                  setSubject(value.slice(0, subjectLimit));
                }} isRequired isDisabled={sending} placeholder="Ex. Problème avec une facture" />
                <TextArea label="Décrivez le problème" value={message} onChange={value => {
                  setSent(false);
                  setMessage(value.slice(0, messageLimit));
                }} isRequired isDisabled={sending} rows={4} maxLength={messageLimit} />
                {error && <Banner status="error" title={error} role="alert" />}
                <HStack hAlign="end">
                  <Button type="submit" variant="primary" label={sending ? "Envoi…" : "Envoyer le ticket"}
                    isLoading={sending} isDisabled={!sending && (!subject.trim() || !message.trim())} />
                </HStack>
              </VStack>
            </VStack>
          </Card>

          <Card padding={4}>
            <VStack gap={3}>
              <Heading level={6} accessibilityLevel={3}>Support Mohasib</Heading>
              <Text type="supporting">Échangez avec l’équipe Mohasib sur WhatsApp.</Text>
              <HStack><Button variant="secondary" label="Contacter le support" icon={<MessageCircle size={15} />}
                href={whatsappUrl()} target="_blank" rel="noopener noreferrer" /></HStack>
            </VStack>
          </Card>
        </VStack>
      </WorkspaceSidePanel>}
    </InternationalizationProvider>
  );
}
