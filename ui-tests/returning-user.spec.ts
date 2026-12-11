import { test, expect, makeElection } from "./support/fixtures";
import type { Page } from "@playwright/test";

/** Stops the app's JavaScript from loading, leaving only the static HTML and its inline script. */
async function blockAppScripts(page: Page) {
  await page.route("**/_next/static/**/*.js", (route) => route.abort());
}

const landingHeading = (page: Page) => page.getByRole("heading", { name: "Run Fair Elections with STV" });

test.describe("Returning signed-in users", () => {
  test("first-time visitors get the landing page in the static HTML", async ({ page, api }) => {
    void api;
    await blockAppScripts(page);
    await page.goto("/");
    await expect(landingHeading(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign Out" })).toBeHidden();
    await expect(page.getByTestId("election-skeleton").first()).toBeHidden();
  });

  test("skip the landing page from the first paint, before the app's code loads", async ({ page, api, signIn }) => {
    api.json("GET", "elections", [makeElection({ name: "Open poll" })]);
    await signIn();
    await expect(page.getByText("Open poll")).toBeVisible();

    await blockAppScripts(page);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Elections", exact: true })).toBeVisible();
    await expect(page.getByTestId("election-skeleton").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign Out" })).toBeVisible();
    await expect(landingHeading(page)).toBeHidden();
    await expect(page.getByRole("button", { name: "Sign In", exact: true })).toBeHidden();
  });

  test("see last visit's elections while the API is still answering, then the fresh list", async ({ page, api, signIn }) => {
    api.json("GET", "elections", [makeElection({ id: "e1", name: "Open poll" })]);
    await signIn();
    await expect(page.getByText("Open poll")).toBeVisible();

    // The list is saved shortly after it arrives.
    await expect.poll(() => page.evaluate(() => localStorage.getItem("cascade.queryCache") ?? "")).toContain("Open poll");
    // The next load's request hangs until we let it through.
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    api.on("GET", "elections", async (route) => {
      await released;
      await route.fulfill({ json: [makeElection({ id: "e1", name: "Open poll" }), makeElection({ id: "e2", name: "New poll" })] });
    });

    await page.reload();
    await expect(page.getByText("Open poll")).toBeVisible();
    await expect(landingHeading(page)).toBeHidden();
    await expect(page.getByTestId("election-skeleton")).toHaveCount(0);

    release();
    await expect(page.getByText("New poll")).toBeVisible();
  });

  test("signing out forgets the hint and the saved elections", async ({ page, api, signIn }) => {
    api.json("GET", "elections", [makeElection({ name: "Secret poll" })]);
    await signIn();
    await expect(page.getByText("Secret poll")).toBeVisible();

    await page.getByRole("button", { name: "Sign Out" }).click();
    await expect(landingHeading(page)).toBeVisible();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("cascade.signedInUid"))).toBeNull();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("cascade.queryCache") ?? "")).not.toContain("Secret poll");

    await blockAppScripts(page);
    await page.reload();
    await expect(landingHeading(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign Out" })).toBeHidden();
  });

  test("an expired session falls back to the landing page", async ({ page, api, signIn, auth }) => {
    void auth;
    api.json("GET", "elections", [makeElection({ name: "Old poll" })]);
    await signIn();
    await expect(page.getByText("Old poll")).toBeVisible();

    // Firebase rejects the stored session on the next load.
    await page.route("https://securetoken.googleapis.com/**", (route) =>
      route.fulfill({ status: 400, json: { error: { code: 400, message: "TOKEN_EXPIRED" } } }),
    );
    await page.route("https://identitytoolkit.googleapis.com/**", (route) =>
      route.fulfill({ status: 400, json: { error: { code: 400, message: "USER_NOT_FOUND" } } }),
    );
    await page.evaluate(() => {
      // Make the stored ID token look expired so Firebase has to refresh it.
      const request = indexedDB.open("firebaseLocalStorageDb");
      return new Promise<void>((resolve) => {
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction("firebaseLocalStorage", "readwrite");
          const store = tx.objectStore("firebaseLocalStorage");
          store.getAll().onsuccess = (e) => {
            for (const row of (e.target as IDBRequest).result) {
              if (row.value?.stsTokenManager) {
                row.value.stsTokenManager.expirationTime = 0;
                store.put(row);
              }
            }
          };
          tx.oncomplete = () => resolve();
        };
      });
    });

    await page.reload();
    await expect(landingHeading(page)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText("Old poll")).toBeHidden();
    await expect.poll(() => page.evaluate(() => localStorage.getItem("cascade.signedInUid"))).toBeNull();
  });
});
