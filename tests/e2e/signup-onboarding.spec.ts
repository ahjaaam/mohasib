import { expect, test, type Page } from "@playwright/test";

async function trackProgress(page: Page) {
  const snapshots: Record<string, unknown>[] = [];
  await page.route("**/api/onboarding/progress", async route => {
    snapshots.push(route.request().postDataJSON());
    await route.fulfill({ json: { ok: true } });
  });
  return snapshots;
}
async function introduce(page: Page) {
  await page.getByLabel("Nom complet").fill("Sam Test");
  await page.getByLabel("Numéro de téléphone").fill("+212600000000");
  await page.getByLabel("Adresse e-mail").fill("sam@example.test");
  await page.getByLabel("Mot de passe", { exact: true }).fill("StrongTest123!");
  await page.getByLabel("Confirmer le mot de passe").fill("StrongTest123!");
}

test("three-step signup saves progress, preserves answers and completes with package intent", async ({ page }) => {
  const snapshots = await trackProgress(page);
  let submitted: Record<string, unknown> | undefined;
  await page.route("**/auth/v1/signup**", async route => {
    submitted = route.request().postDataJSON();
    await route.fulfill({ json: { user: { id: "test-user", identities: [{ id: "email" }] }, session: null } });
  });
  await page.goto("/inscription");
  await expect(page.getByRole("heading", { name: "Faisons connaissance" })).toBeVisible();
  await expect(page.getByText("Étape 1 sur 3")).toBeVisible();
  await page.getByRole("button", { name: "Trouver ma formule" }).click();
  await expect(page.getByRole("heading", { name: "Faisons connaissance" })).toBeVisible();
  await introduce(page);
  await page.getByRole("button", { name: "Trouver ma formule" }).click();
  await expect(page.getByRole("heading", { name: "Trouvons votre formule" })).toBeVisible();
  await page.getByRole("button", { name: "Annuel · −20 %" }).click();
  await page.getByRole("radio", { name: "Business", exact: false }).check();
  await page.getByRole("button", { name: "Personnaliser mon espace" }).click();
  await expect(page.getByRole("heading", { name: "Parlez-nous de votre activité" })).toBeVisible();
  await expect(page.getByText("Dernière étape, Sam !", { exact: false })).toBeVisible();
  await page.getByLabel("Entreprise", { exact: true }).fill("Test SARL");
  await page.getByLabel("Votre rôle").selectOption("Dirigeant de TPE/PME");
  await page.getByLabel("Taille de l’entreprise").selectOption("2–5");
  await page.getByLabel("Documents par mois").selectOption("20–50");
  await page.getByRole("button", { name: "Créer mon compte", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "sélectionnez au moins un besoin" })).toBeVisible();
  await page.getByLabel("Facturation et devis", { exact: true }).check();
  await page.getByRole("button", { name: "Retour", exact: true }).click();
  await page.getByRole("button", { name: "Retour", exact: true }).click();
  await expect(page.getByLabel("Nom complet")).toHaveValue("Sam Test");
  await expect(page.getByLabel("Mot de passe", { exact: true })).toHaveValue("StrongTest123!");
  await page.getByRole("button", { name: "Trouver ma formule" }).click();
  await expect(page.getByRole("radio", { name: "Business", exact: false })).toBeChecked();
  await page.getByRole("button", { name: "Personnaliser mon espace" }).click();
  await page.getByRole("button", { name: "Créer mon compte", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Vérifiez votre adresse e-mail" })).toBeVisible();
  expect(submitted?.data).toMatchObject({ requested_package: "business", billing_period: "yearly", onboarding_attempt_id: expect.any(String) });
  expect(submitted?.data).not.toHaveProperty("password");
  expect(snapshots.some(s => s.completed === true)).toBe(true);
  for (const snapshot of snapshots) {
    expect(snapshot).not.toHaveProperty("password");
    expect(snapshot).not.toHaveProperty("confirmPassword");
    expect(JSON.stringify(snapshot)).not.toContain("StrongTest123!");
  }
});

test("abandoning after package selection saves the last screen and entered details", async ({ page }) => {
  const snapshots = await trackProgress(page);
  await page.goto("/inscription?plan=business");
  await introduce(page);
  await page.getByRole("button", { name: "Trouver ma formule" }).click();
  await page.getByRole("button", { name: "Personnaliser mon espace" }).click();
  await page.getByLabel("Entreprise", { exact: true }).fill("Unfinished SARL");
  await expect.poll(() => snapshots.some(s => s.step === 3 && s.company === "Unfinished SARL")).toBe(true);
  const body = snapshots.at(-1)!;
  expect(body).toMatchObject({ full_name: "Sam Test", email: "sam@example.test", phone: "+212600000000", requested_package: "business", step: 3, completed: false });
  await page.goto("/connexion");
  expect(snapshots.every(s => s.completed === false)).toBe(true);
});

test("free invoicing keeps the business step short", async ({ page }) => {
  await trackProgress(page);
  await page.goto("/inscription?plan=free");
  await introduce(page);
  await page.getByRole("button", { name: "Trouver ma formule" }).click();
  await expect(page.getByRole("radio", { name: "Gratuit", exact: false })).toBeChecked();
  await expect(page.getByText("67 %", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Personnaliser mon espace" }).click();
  await expect(page.getByLabel("Votre rôle")).toHaveCount(0);
  await expect(page.getByLabel("Entreprise", { exact: true })).toBeVisible();
});

test("invited collaborators have one identity screen", async ({ page }) => {
  await page.route("**/api/invitations/demo-token", route => route.fulfill({ json: { email: "invited@example.test", track: "comptable" } }));
  await page.goto("/inscription?invitation=demo-token");
  await expect(page.getByText("Étape 1 sur 1")).toBeVisible();
  await expect(page.getByLabel("Adresse e-mail")).toHaveValue("invited@example.test");
  await expect(page.getByRole("button", { name: "Créer mon accès", exact: true })).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
});

test("older cabinet links use the shared packages", async ({ page }) => {
  await trackProgress(page);
  await page.goto("/inscription?user_type=fiduciaire&plan=business");
  await introduce(page);
  await page.getByRole("button", { name: "Trouver ma formule" }).click();
  await expect(page.getByRole("radio", { name: "Business", exact: false })).toBeChecked();
  await expect(page.getByText("Cabinet · Sur mesure")).toHaveCount(0);
});

 test("captures a partial introduction and the package from a pricing link", async ({ page }) => {
  const snapshots = await trackProgress(page);
  await page.goto("/inscription?plan=business&billing=yearly");
  await page.getByLabel("Nom complet").fill("Sam Partial");
  await page.getByLabel("Adresse e-mail").fill("partial@example.test");
  await expect.poll(() => snapshots.some(s => s.step === 1 && s.email === "partial@example.test" && s.requested_package === "business")).toBe(true);
  expect(snapshots.at(-1)).toMatchObject({ full_name: "Sam Partial", billing_period: "yearly", completed: false });
});
