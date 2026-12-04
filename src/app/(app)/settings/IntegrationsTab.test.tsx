import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ManzaIntegration", async () => import("../../../components/ManzaIntegration"));
vi.mock("@/components/YouCanIntegration", async () => import("../../../components/YouCanIntegration"));
vi.mock("@/components/IntegrationCard", async () => import("../../../components/IntegrationCard"));
vi.mock("@/components/WorkspaceFormDrawer", async () => import("../../../components/WorkspaceFormDrawer"));
vi.mock("@/components/GoogleDriveIcon", () => ({ default: () => null }));
vi.mock("@/components/IntegrationLogos", () => ({
  GmailLogo: () => null,
  ManzaLogo: () => null,
  OutlookLogo: () => null,
  YouCanLogo: () => null,
}));
import IntegrationsTab from "./IntegrationsTab";
beforeEach(() => vi.stubGlobal("React", React));
afterEach(() => vi.unstubAllGlobals());
function render(company = {}, dossierId?: string) { return renderToStaticMarkup(React.createElement(IntegrationsTab, { company, dossierId })); }
describe("independent receiving and sending mailbox settings", () => {
  it("groups both mailbox purposes in a single card per provider", () => {
    const html = render({ gmail_connected: true, gmail_email: "documents@atlas.ma" });
    expect(html.match(/>Gmail<\/h2>/g)).toHaveLength(1);
    expect(html.match(/>Outlook<\/h2>/g)).toHaveLength(1);
    expect(html).toContain("Non connecté");
    expect(html).toContain(">Connecté<");
    expect(html).toMatch(/<label[^>]*>Rechercher une application<\/label>/);
  });
  it("offers separate connection links for document import and outgoing messages", () => {
    const html = render();
    expect(html).toContain("Réception des documents"); expect(html).toContain("Envoi des emails");
    expect(html).toContain('href="/api/oauth/gmail/connect"');
    expect(html).toContain('href="/api/oauth/outlook/connect"');
    expect(html).toContain('href="/api/oauth/gmail/connect?purpose=send"');
    expect(html).toContain('href="/api/oauth/outlook/connect?purpose=send"');
    expect(html).toContain("Connecter Gmail pour envoyer");
    expect(html).toContain("la même adresse que pour la réception, ou une autre");
  });
  it("does not present a receiving account as a connected sending account", () => {
    const html = render({ gmail_connected: true, gmail_email: "documents@atlas.ma" });
    expect(html).toContain("documents@atlas.ma"); expect(html).toContain("Connecter Gmail pour envoyer");
    expect(html).not.toContain("Déconnecter l’envoi"); expect(html).not.toContain("Envoi d’emails autorisé");
  });
  it("shows different receiving and sending addresses with independent disconnection controls", () => {
    const html = render({ gmail_connected: true, gmail_email: "documents@atlas.ma", gmail_send_connected: true, gmail_send_enabled: true, gmail_send_email: "commercial@atlas.ma" });
    expect(html).toContain("documents@atlas.ma"); expect(html).toContain("commercial@atlas.ma");
    expect(html).toContain("Déconnecter l’envoi"); expect(html).toContain("Changer ou reconnecter l’adresse");
  });
  it("allows the same email while keeping the purpose-specific connections independent", () => {
    const html = render({ gmail_connected: true, gmail_email: "compta@atlas.ma", gmail_send_connected: true, gmail_send_enabled: true, gmail_send_email: "compta@atlas.ma" });
    expect(html).toContain("Même adresse que pour la réception ; connexion d’envoi indépendante.");
  });
  it("keeps dossier sending connections scoped and separate from its receiving connection", () => {
    const html = render({ outlook_connected: true }, "dossier-1");
    expect(html).toContain('href="/api/oauth/outlook/connect?dossierId=dossier-1&amp;purpose=send"');
    expect(html).toContain('href="/api/oauth/gmail/connect?dossierId=dossier-1"');
    expect(html).not.toContain("Connecter Drive");
  });
});
