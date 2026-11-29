import { chromium, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL ?? "chrome",
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors: string[] = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text());
});
const base = process.env.UI_BASE_URL ?? "http://127.0.0.1:3000";
try {
  await mkdir(".local/screenshots", { recursive: true });
  await page.goto(base);
  await expect(
    page.getByRole("heading", { name: "Šiandien", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: ".local/screenshots/overview-desktop.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Peržiūrėti", exact: true })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Pažymėti kaip peržiūrėtą" }).click();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(
    page.getByRole("heading", { name: /vienas klausimas/ }),
  ).toBeVisible();
  const overviewFilter = page.getByRole("group", { name: "Apžvalgos filtras" });
  await overviewFilter
    .getByRole("button", { name: "Veikla", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Naujausia veikla", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Peržiūrėti", exact: true }),
  ).toHaveCount(0);
  await overviewFilter
    .getByRole("button", { name: "Reikia dėmesio", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Peržiūrėti", exact: true }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("heading", { name: "Naujausia veikla", exact: true }),
  ).toHaveCount(0);
  await overviewFilter
    .getByRole("button", { name: "Visi darbai", exact: true })
    .click();
  for (const path of [
    "chat",
    "projects",
    "agents",
    "automations",
    "knowledge",
    "improve",
    "settings",
  ]) {
    await page.goto(`${base}/${path}`);
    await expect(page.locator("h1")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.goto(`${base}/chat`);
  await page
    .getByLabel("Jūsų mintis")
    .fill("Sintetinis bandymas: dokumentų katalogo planas.");
  await page.getByRole("button", { name: "Išsaugoti juodraštį" }).click();
  await page.reload();
  await expect(
    page.getByText("Sintetinis bandymas: dokumentų katalogo planas.", {
      exact: true,
    }),
  ).toBeVisible();
  await page.goto(`${base}/projects`);
  // The task board opens on what waits for the owner; "Vyksta" shows work in
  // progress, and a card opens a sheet with the plan and a task chat.
  await page
    .getByRole("group", { name: "Rodyti užduotis" })
    .getByRole("button", { name: /^Vyksta/ })
    .click();
  await expect(page.getByText("Savaitės santraukos šablonas")).toBeVisible();
  await expect(page.getByText("Dokumentų skirstymo planas")).toHaveCount(0);
  await page.getByText("Savaitės santraukos šablonas").click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("tab", { name: "Pokalbis" }).click();
  await page.getByLabel("Žinutė apie šią užduotį").fill("Sintetinė žinutė");
  await page.getByRole("button", { name: "Siųsti" }).click();
  await expect(
    page.getByText("Sintetinė žinutė", { exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  // Every page explains itself in one visible sentence.
  await expect(
    page.getByText("Kas laukia jūsų sprendimo ir kas pasikeitė.", {
      exact: true,
    }),
  ).toBeVisible();
  const helpBounds = await page.locator(".page-intro").boundingBox();
  expect(
    helpBounds && helpBounds.x >= 0 && helpBounds.x + helpBounds.width <= 390,
  ).toBe(true);
  // The phone tab bar reaches the five main places in one tap.
  await page
    .getByRole("navigation", { name: "Greita navigacija" })
    .getByRole("link", { name: "Darbai" })
    .click();
  await expect(page).toHaveURL(`${base}/projects`);
  await page.goto(base);
  await page.getByRole("button", { name: "Atverti meniu" }).click();
  await page
    .getByRole("dialog")
    .getByRole("link", { name: "Žinios", exact: true })
    .click();
  await expect(page).toHaveURL(`${base}/knowledge`);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  for (const path of [
    "",
    "chat",
    "projects",
    "agents",
    "automations",
    "knowledge",
    "improve",
    "settings",
  ]) {
    await page.goto(`${base}/${path}`);
    await expect(page.locator("h1")).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await page.getByRole("button", { name: "Atkurti demonstraciją" }).click();
  await page.goto(base);
  await expect(
    page.getByRole("heading", { name: /2 klausimai/ }),
  ).toBeVisible();
  await page.screenshot({
    path: ".local/screenshots/overview-mobile.png",
    fullPage: true,
  });
  expect(errors).toEqual([]);
  console.log(
    "UI verified: all navigation at 1440/390px, dialog, review persistence, draft persistence, filtering, mobile navigation, reset; no runtime errors.",
  );
} finally {
  await browser.close();
}
