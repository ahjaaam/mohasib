import { expect, test } from "@playwright/test";

test("public pages and authentication entry points render", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/Mohasib/i);
  await expect(page.locator("body")).toContainText(/comptab|factur|Mohasib/i);

  await page.goto("/tarifs");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('a[href="/tarifs"], a[href="/a-propos"]')).toHaveCount(0);

  await page.goto("/auth/login");
  await expect(page.getByRole("textbox", { name: /e-?mail/i })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Mot de passe", exact: true })).toBeVisible();

  await page.goto("/auth/signup");
  await expect(page.getByRole("heading", { name: "Faisons connaissance" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: /e-?mail/i })).toBeVisible();

  await page.goto("/facturation");
  const facturationBrand = page.getByRole("link", { name: "Mohasib", exact: true });
  await expect(facturationBrand).toBeVisible();
  await expect(facturationBrand.getByRole("img", { name: "Mohasib AI" })).toHaveAttribute("src", /logo2\.png/);
  await expect(page.getByRole("link", { name: "Appeler le 06 70 10 19 52" })).toHaveAttribute("href", "tel:+212670101952");
  await expect(page.getByRole("link", { name: "Se connecter" })).toBeVisible();
});

test("homepage service actions open Mohasib's WhatsApp contact", async ({ page }) => {
  await page.goto("/");
  const appointment = page.getByRole("link", { name: "Prendre un RDV" });
  const companyFormation = page.getByRole("link", { name: "Créer mon entreprise" });
  await expect(appointment).toBeVisible();
  await expect(companyFormation).toBeVisible();
  await expect(appointment).toHaveAttribute("href", /^https:\/\/wa\.me\/\d+\?text=.+/);
  await expect(companyFormation).toHaveAttribute("href", /^https:\/\/wa\.me\/\d+\?text=.+/);
  expect(await appointment.getAttribute("href")).not.toBe(await companyFormation.getAttribute("href"));
});

test("health endpoint reports a ready release", async ({ request }) => {
  const response = await request.get("/api/health");
  expect(response.ok()).toBeTruthy();
  expect(response.headers()["content-security-policy"]).toContain("default-src 'self'");

  const payload = await response.json();
  expect(payload.status).toBe("ok");
  expect(payload.checks.configuration).toBe("ok");
});

test("protected application routes do not expose private content anonymously", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/(auth\/login|connexion)(\?|$)/);
});

test("localized protected routes resolve without redirect loops", async ({ page }) => {
  for (const route of ["/tableau-de-bord", "/factures", "/notes-de-frais", "/parametres"]) {
    const response = await page.goto(route);
    expect(response?.status()).toBeLessThan(400);
    await expect(page).toHaveURL(/\/(auth\/login|connexion)(\?|$)/);
  }
});
