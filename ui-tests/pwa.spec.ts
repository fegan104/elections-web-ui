import { test, expect, type Page } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";

// These tests exercise the real service worker built into out/sw.js, so they allow it
// (every other spec blocks it). They need no API mocks: nothing here depends on election data.
test.use({ serviceWorkers: "allow" });

const appBar = (page: Page) => page.getByRole("link", { name: "cascade-elections" });

/** Loads `/` and waits until the service worker has installed and controls the page. */
async function installServiceWorker(page: Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
    }
  });
}

test.describe("Installable app and offline support", () => {
  test("links a valid web app manifest with icons", async ({ page, request }) => {
    await page.goto("/");
    const href = await page.locator('link[rel="manifest"]').getAttribute("href");
    expect(href).toBe("/manifest.webmanifest");

    const manifest = await (await request.get(href!)).json();
    expect(manifest).toMatchObject({ name: "cascade-elections", start_url: "/", display: "standalone" });
    const sizes = manifest.icons.map((icon: { sizes: string }) => icon.sizes);
    expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
    expect(manifest.icons.some((icon: { purpose: string }) => icon.purpose === "maskable")).toBe(true);
    for (const icon of manifest.icons) {
      expect((await request.get(icon.src)).ok(), icon.src).toBe(true);
    }
  });

  test("pages open offline once the app has been visited", async ({ page, context }) => {
    await installServiceWorker(page);

    await context.setOffline(true);
    // A page never opened before, with a query string, straight from the precache.
    await page.goto("/vote?electionId=some-election");
    await expect(appBar(page)).toBeVisible();
    await page.goto("/about");
    await expect(appBar(page)).toBeVisible();
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Run Fair Elections with STV" })).toBeVisible();
  });

  test("never caches election API responses", async ({ page }) => {
    await installServiceWorker(page);
    // A same-origin API call, as in production where Firebase Hosting serves /api/v1.
    await page.evaluate(() => fetch("/api/v1/elections/some-election").catch(() => null));

    const cachedUrls = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) {
        for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
      }
      return urls;
    });
    expect(cachedUrls.length).toBeGreaterThan(0);
    expect(cachedUrls.filter((url) => url.includes("/api/"))).toEqual([]);
  });

  test("offers to reload when a new version is deployed", async ({ page }) => {
    await installServiceWorker(page);
    await expect(page.getByText("A new version is available.")).toBeHidden();

    // Simulate a deploy by changing out/sw.js (Playwright can't intercept the worker script).
    // The change is only a comment, so other tests that load it meanwhile are unaffected.
    const swPath = "out/sw.js";
    const original = await readFile(swPath, "utf8");
    try {
      await writeFile(swPath, `${original}\n// next deploy ${Date.now()}`);
      await page.reload();

      const snackbar = page.getByRole("status").filter({ hasText: "A new version is available." });
      await expect(snackbar).toBeVisible();
      const reloaded = page.waitForEvent("load");
      await snackbar.getByRole("button", { name: "Reload" }).click();
      await reloaded;
      await expect(appBar(page)).toBeVisible();
      await expect(page.getByText("A new version is available.")).toBeHidden();
    } finally {
      await writeFile(swPath, original);
    }
  });
});
