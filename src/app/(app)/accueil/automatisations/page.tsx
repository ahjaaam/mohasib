// Adapted from the Astryx table-grouped page and ListBasicList block.
"use client";

import { BookOpen, CalendarDays, CreditCard, FileScan, HardDrive, Mail, Repeat, ShoppingBag } from "lucide-react";
import { Icon } from "@astryxdesign/core/Icon";
import { List, ListItem } from "@astryxdesign/core/List";
import { VStack } from "@astryxdesign/core/Layout";
import { Text } from "@astryxdesign/core/Text";
import PageHeader from "@/components/PageHeader";
import { usePermissions } from "@/hooks/usePermissions";
import { NAVIGATION_ICONS } from "@/lib/navigation-icons";
import { ROUTES } from "@/lib/routes";
import { WORKSPACE_INTEGRATIONS_PATH } from "@/lib/workspace-integrations";
import { WORKSPACE_LABELS } from "@/lib/workspace-labels";

const integrations = WORKSPACE_INTEGRATIONS_PATH;

export default function AutomatisationsPage() {
  const { can, isOwner } = usePermissions();
  const canReadPurchases = can("document", "read");
  const canReadAccounting = can("accounting", "read");
  const canManageIntegrations = isOwner && can("settings", "update");

  const workflows = [
    {
      title: "Import des factures par e-mail",
      description: "Les factures reçues dans une boîte Gmail ou Outlook connectée arrivent dans Achats pour vérification.",
      icon: Mail,
      href: canManageIntegrations ? `${integrations}#integration-gmail` : ROUTES.INBOX,
      visible: canReadPurchases,
    },
    {
      title: "Lecture des factures fournisseurs",
      description: "À l’import, Mohasib extrait les données de la facture pour préparer sa vérification.",
      icon: FileScan,
      href: ROUTES.INBOX,
      visible: canReadPurchases,
    },
    {
      title: "Factures récurrentes",
      description: "Ouvrez une facture émise en MAD et choisissez « Rendre récurrente » pour générer un brouillon chaque mois.",
      icon: Repeat,
      href: ROUTES.FACTURES,
      visible: can("invoice", "read") && can("invoice", "create"),
    },
    {
      title: "Écritures automatiques",
      description: "Consultez les écritures enregistrées automatiquement après validation des opérations.",
      icon: BookOpen,
      href: ROUTES.ECRITURES_AUTOMATIQUES,
      visible: canReadAccounting,
    },
    {
      title: "Archivage dans Google Drive",
      description: "Avec Google Drive connecté, les documents archivés sont sauvegardés dans Drive.",
      icon: HardDrive,
      href: `${integrations}#integration-drive`,
      visible: canManageIntegrations,
    },
    {
      title: "Synchronisation avec Google Agenda",
      description: "Une fois Google Agenda connecté, les changements apportés à vos événements dans Mohasib sont synchronisés.",
      icon: CalendarDays,
      href: `${integrations}#integration-calendar`,
      visible: canManageIntegrations,
    },
    {
      title: "Synchronisation des commandes YouCan",
      description: "Connectez votre boutique pour importer les commandes et actualiser leurs statuts dans Mohasib.",
      icon: ShoppingBag,
      href: `${integrations}#integration-youcan`,
      visible: canManageIntegrations,
    },
    {
      title: "Suivi des paiements Manza",
      description: "Une fois Manza connecté, le statut des liens de paiement est actualisé pour que vous puissiez confirmer les règlements.",
      icon: CreditCard,
      href: `${integrations}#integration-manza`,
      visible: canManageIntegrations,
    },
  ].filter(workflow => workflow.visible);

  return (
    <VStack>
      <PageHeader
        title={WORKSPACE_LABELS.AUTOMATISATIONS}
        subtitle="Retrouvez les tâches que Mohasib peut automatiser dans votre espace."
        icon={<Icon icon={NAVIGATION_ICONS.automations} size="sm" />}
      />
      {workflows.length ? (
        <List aria-label="Automatisations disponibles" density="balanced" hasDividers>
          {workflows.map(({ title, description, icon, href }) => (
            <ListItem
              key={title}
              label={<Text type="label" textWrap="wrap">{title}</Text>}
              description={<Text type="supporting" textWrap="wrap">{description}</Text>}
              startContent={<Icon icon={icon} color="secondary" />}
              endContent={<Icon icon="chevronRight" color="secondary" size="sm" />}
              href={href}
            />
          ))}
        </List>
      ) : (
        <Text as="p" type="supporting">Aucune automatisation disponible avec vos droits actuels.</Text>
      )}
    </VStack>
  );
}
