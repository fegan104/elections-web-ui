import { test, expect } from "@playwright/test";

// Exercises the real service worker in out/sw.js, like pwa.spec.ts. Full Chromium (in headless
// mode) rather than the headless shell, which always denies notification permission.
// `playwright install chromium` installs both.
test.use({ serviceWorkers: "allow", channel: "chromium" });

async function installServiceWorker(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true }));
    }
  });
}

test.describe("Results notifications in the service worker", () => {
  test("a push from the API shows a notification that links to the results", async ({ page, context }) => {
    await context.grantPermissions(["notifications"], { origin: "http://localhost:3100" });
    const cdp = await context.newCDPSession(page);
    await cdp.send("ServiceWorker.enable");
    const registered = new Promise<string>((resolve) => {
      cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
        const ours = registrations.find((r: { scopeURL: string; isDeleted: boolean }) => r.scopeURL.startsWith("http://localhost:3100") && !r.isDeleted);
        if (ours) resolve(ours.registrationId);
      });
    });
    await installServiceWorker(page);
    const registrationId = await registered;

    // Chromium's DevTools can deliver a push straight to the worker, as a push service would.
    const message = { title: "Results are in", body: "Board election has closed. See who won.", url: "/view-results?electionId=e1", tag: "results-e1" };
    await cdp.send("ServiceWorker.deliverPushMessage", { origin: "http://localhost:3100", registrationId, data: JSON.stringify(message) });

    await expect.poll(() => page.evaluate(async () => {
      const notifications = await (await navigator.serviceWorker.ready).getNotifications();
      return notifications.map((n) => ({ title: n.title, body: n.body, tag: n.tag, url: n.data?.url }));
    })).toEqual([{ title: "Results are in", body: "Board election has closed. See who won.", tag: "results-e1", url: "/view-results?electionId=e1" }]);
  });
});
