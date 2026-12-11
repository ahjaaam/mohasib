import { expect, test } from "@playwright/test";

test("public site stays light and preserves a saved dark preference", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addInitScript(() => localStorage.setItem("mohasib-theme", "dark"));

  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.locator("html")).toHaveCSS("color-scheme", "light");

  await page.getByRole("link", { name: "Confidentialité", exact: true }).click();
  await expect(page).toHaveURL(/\/confidentialite$/);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  for (const path of ["/cgu", "/auth/login", "/auth/signup"]) {
    await page.goto(path);
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  }

  expect(await page.evaluate(() => localStorage.getItem("mohasib-theme"))).toBe("dark");
});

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
  await expect(page.getByRole("textbox", { name: /e-?mail/i })).toBeVisible();
});

test("invoicing domain renders the signed-out workspace", async ({ request }) => {
  const host = new URL(process.env.NEXT_PUBLIC_INVOICING_URL || "https://facturation.mohasibai.com").host;
  const response = await request.get("/", { headers: { host }, maxRedirects: 0 });
  expect(response.ok()).toBeTruthy();
  const html = await response.text();
  expect(html).toContain('href="tel:+212670101952"');
  expect(html).toContain("Se connecter");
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
