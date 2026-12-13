import { test, expect, makeElection, openResults, closedResults, CURRENT_USER } from "./support/fixtures";
import type { Page } from "@playwright/test";

/** The API's VAPID public key (any 65-byte uncompressed P-256 point will do for the browser fake). */
const SERVER_KEY = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const ENDPOINT = "https://fcm.googleapis.com/fcm/send/this-browser";

type FakePushOptions = {
  /** Notification.permission before anything is asked. */
  permission?: NotificationPermission;
  /** What the person answers when the browser prompts. */
  answer?: NotificationPermission;
  /** A subscription this browser already has, and the server key it was made with. */
  existingKey?: string | null;
  /** Leave PushManager out, like Safari on iOS outside the installed app. */
  noPush?: boolean;
  /** The push service URL the browser hands out. */
  endpoint?: string;
};

/**
 * Stands in for the browser's Notification and Push APIs. Every other spec blocks the service
 * worker (so mocks see API calls), and headless Chromium can't reach a real push service anyway.
 * The page's calls are recorded on window.__push.
 */
async function fakePush(page: Page, options: FakePushOptions = {}) {
  await page.addInitScript(({ permission, answer, existingKey, noPush, endpoint }) => {
    const decode = (value: string) => {
      const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
      return Uint8Array.from(atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4)), (c) => c.charCodeAt(0)).buffer;
    };
    const state = {
      permission,
      permissionRequests: 0,
      subscribeCalls: [] as number[][],
      subscribeInTap: [] as boolean[],
      unsubscribed: 0,
      subscription: null as unknown,
    };
    const makeSubscription = (key: ArrayBuffer) => ({
      endpoint,
      options: { applicationServerKey: key, userVisibleOnly: true },
      toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8", auth: "BTBZMqHH6r4Tts7J_aSIgg" } }),
      unsubscribe: async () => { state.unsubscribed++; state.subscription = null; return true; },
    });
    if (existingKey) state.subscription = makeSubscription(decode(existingKey));
    (window as unknown as { __push: typeof state }).__push = state;

    Object.defineProperty(Notification, "permission", { get: () => state.permission });
    Notification.requestPermission = async () => {
      state.permissionRequests++;
      state.permission = answer;
      return answer;
    };
    const pushManager = {
      getSubscription: async () => state.subscription,
      // Like Safari: subscribe() must be called synchronously from the tap's event handler, and it
      // shows the permission prompt itself.
      subscribe: ({ applicationServerKey, userVisibleOnly }: { applicationServerKey: Uint8Array; userVisibleOnly: boolean }) => {
        const inTap = window.event?.type === "click";
        state.subscribeCalls.push(Array.from(applicationServerKey));
        state.subscribeInTap.push(inTap);
        if (!inTap) return Promise.reject(new DOMException("Push notification prompting can only be done from a user gesture.", "NotAllowedError"));
        if (!userVisibleOnly) return Promise.reject(new DOMException("userVisibleOnly must be true", "NotAllowedError"));
        if (state.permission !== "granted") {
          state.permissionRequests++;
          state.permission = answer;
          if (answer !== "granted") return Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
        }
        state.subscription = makeSubscription(applicationServerKey.slice().buffer);
        return Promise.resolve(state.subscription);
      },
    };
    Object.defineProperty(ServiceWorkerContainer.prototype, "ready", { get: () => Promise.resolve({ pushManager }) });
    if (noPush) {
      delete (window as unknown as { PushManager?: unknown }).PushManager;
    } else if (!("PushManager" in window)) {
      (window as unknown as { PushManager: unknown }).PushManager = function PushManager() {};
    }
  }, { permission: options.permission ?? "default", answer: options.answer ?? "granted", existingKey: options.existingKey ?? null, noPush: options.noPush ?? false, endpoint: options.endpoint ?? ENDPOINT });
}

const pushState = (page: Page) => page.evaluate(() => (window as unknown as { __push: { permissionRequests: number; subscribeCalls: number[][]; subscribeInTap: boolean[]; unsubscribed: number } }).__push);
const notifyButton = (page: Page) => page.getByRole("button", { name: "Notify me when results are in" });
const notifyingStatus = (page: Page) => page.getByRole("status").filter({ hasText: "We'll notify you when results are in." });

/** A subscription exactly as Safari (macOS, or an iPhone Home Screen app) gives it. */
const SAFARI_ENDPOINT = "https://web.push.apple.com/QGz3nB1yEJbqk1X_5gJk5VhTn4yQ7f9u0VZ9Jk0YwL2dYw";

test.describe("Results notifications", () => {
  test.beforeEach(async ({ api }) => {
    api.json("GET", "push/public-key", { publicKey: SERVER_KEY });
    api.on("POST", "elections/notifications/subscribe", (route) => route.fulfill({ json: { subscribed: true } }));
    api.on("POST", "elections/notifications/unsubscribe", (route) => route.fulfill({ json: { subscribed: false } }));
    api.json("POST", "elections/notifications/status", { subscribed: false });
  });

  test("after voting, asks for permission only when tapped, then subscribes this browser", async ({ page, api, signIn }) => {
    await fakePush(page);
    api.json("GET", "elections/e1", makeElection());
    api.on("POST", "elections/vote", (route) => route.fulfill({ status: 200, body: "" }));
    await signIn();
    await page.goto("/vote?electionId=e1");
    await page.locator("h4", { hasText: "Available Candidates" }).locator("..").locator("li button").first().click();
    await page.getByRole("button", { name: "Cast Vote" }).click();
    await page.getByRole("dialog", { name: "Review your ballot" }).getByRole("button", { name: "Submit ballot" }).click();
    await expect(page.getByText("Your ballot was submitted")).toBeVisible();

    await expect(notifyButton(page)).toBeVisible();
    expect((await pushState(page)).permissionRequests).toBe(0);

    await notifyButton(page).click();
    await expect(notifyingStatus(page)).toBeVisible();
    const state = await pushState(page);
    expect(state.permissionRequests).toBe(1);
    expect(state.subscribeCalls).toHaveLength(1);
    expect(state.subscribeInTap).toEqual([true]);
    expect(Buffer.from(state.subscribeCalls[0]).toString("base64url")).toBe(SERVER_KEY);

    const [request] = api.calls("POST", "elections/notifications/subscribe");
    expect(new URL(request.url()).searchParams.get("electionId")).toBe("e1");
    expect(request.headers()["authorization"]).toMatch(/^Bearer ey/);
    expect(request.postDataJSON()).toMatchObject({ endpoint: ENDPOINT, keys: { p256dh: expect.any(String), auth: expect.any(String) } });

    // Turning it off removes this election only, and keeps the browser's push subscription.
    await notifyingStatus(page).getByRole("button", { name: "Turn off" }).click();
    await expect(notifyButton(page)).toBeVisible();
    expect(api.calls("POST", "elections/notifications/unsubscribe")[0].postDataJSON()).toEqual({ endpoint: ENDPOINT });
    expect((await pushState(page)).unsubscribed).toBe(0);
  });

  test("someone who already voted can turn it on too", async ({ page, api, signIn }) => {
    await fakePush(page);
    api.json("GET", "elections/e1", makeElection({ voters: [CURRENT_USER.id] }));
    await signIn();
    await page.goto("/vote?electionId=e1");
    await expect(page.getByText("You've already voted in this election")).toBeVisible();
    await notifyButton(page).click();
    await expect(notifyingStatus(page)).toBeVisible();
  });

  test("the open results page shows that notifications are already on", async ({ page, api, signIn }) => {
    await fakePush(page, { permission: "granted", existingKey: SERVER_KEY });
    api.json("POST", "elections/notifications/status", { subscribed: true });
    api.json("GET", "elections/results", openResults());
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(notifyingStatus(page)).toBeVisible();
    expect(api.calls("POST", "elections/notifications/status")[0].postDataJSON()).toEqual({ endpoint: ENDPOINT });
  });

  test("admins get the option next to closing the election", async ({ page, api, signIn }) => {
    await fakePush(page);
    api.json("GET", "elections/results", openResults({ administrators: [CURRENT_USER.id] }));
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByRole("button", { name: "Close election" })).toBeVisible();
    await expect(notifyButton(page)).toBeVisible();
  });

  test("a subscription made for another server key is replaced", async ({ page, api, signIn }) => {
    const oldKey = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
    await fakePush(page, { permission: "granted", existingKey: oldKey });
    api.json("GET", "elections/results", openResults());
    await signIn();
    await page.goto("/view-results?electionId=e1");
    // The stale subscription is dropped before the tap, so the tap can subscribe straight away.
    await expect.poll(async () => (await pushState(page)).unsubscribed).toBe(1);
    await notifyButton(page).click();
    await expect(notifyingStatus(page)).toBeVisible();
    const state = await pushState(page);
    expect(state.subscribeInTap).toEqual([true]);
    expect(Buffer.from(state.subscribeCalls[0]).toString("base64url")).toBe(SERVER_KEY);
  });

  test("dismissing the browser prompt leaves the button to try again", async ({ page, api, signIn }) => {
    await fakePush(page, { answer: "default" });
    api.json("GET", "elections/results", openResults());
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await notifyButton(page).click();
    await expect.poll(async () => (await pushState(page)).permissionRequests).toBe(1);
    await expect(page.getByRole("alert").filter({ hasText: "weren't allowed" })).toBeVisible();
    await expect(notifyButton(page)).toBeEnabled();
    expect(api.calls("POST", "elections/notifications/subscribe")).toHaveLength(0);
  });

  test("blocking notifications explains how to allow them", async ({ page, api, signIn }) => {
    await fakePush(page, { answer: "denied" });
    api.json("GET", "elections/results", openResults());
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await notifyButton(page).click();
    await expect(page.getByText("Notifications are blocked for this site.")).toBeVisible();
    await expect(notifyButton(page)).toHaveCount(0);
  });

  test("shows the API's reason when subscribing fails", async ({ page, api, signIn }) => {
    await fakePush(page);
    api.json("POST", "elections/notifications/subscribe", { error: "election_closed", message: "This election has already closed, so its results are in." }, 409);
    api.json("GET", "elections/results", openResults());
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await notifyButton(page).click();
    await expect(page.getByRole("alert").filter({ hasText: "already closed" })).toHaveText("This election has already closed, so its results are in.");
    await expect(notifyButton(page)).toBeVisible();
  });

  test("isn't offered when signed out or once results are in", async ({ page, api, signIn }) => {
    await fakePush(page);
    api.json("GET", "elections/results", openResults());
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByRole("button", { name: "Vote" })).toBeVisible();
    await expect(notifyButton(page)).toHaveCount(0);

    api.json("GET", "elections/results", closedResults());
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByRole("list", { name: "Winners" })).toBeVisible();
    await expect(notifyButton(page)).toHaveCount(0);
    expect((await pushState(page)).permissionRequests).toBe(0);
  });

  test.describe("in Safari: an iPhone Home Screen app, or Safari on a Mac", () => {
    test.use({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1" });

    test("subscribes from the tap itself and sends Safari's subscription to the API", async ({ page, api, signIn }) => {
      await fakePush(page, { endpoint: SAFARI_ENDPOINT });
      // An installed Home Screen app runs standalone.
      await page.addInitScript(() => { Object.defineProperty(navigator, "standalone", { get: () => true }); });
      api.json("GET", "elections/results", openResults());
      await signIn();
      await page.goto("/view-results?electionId=e1");
      await expect(page.getByText("Home Screen")).toHaveCount(0);
      await notifyButton(page).click();
      await expect(notifyingStatus(page)).toBeVisible();
      const state = await pushState(page);
      expect(state.subscribeInTap).toEqual([true]);
      expect(state.permissionRequests).toBe(1);
      expect(api.calls("POST", "elections/notifications/subscribe")[0].postDataJSON()).toEqual({
        endpoint: SAFARI_ENDPOINT,
        expirationTime: null,
        keys: { p256dh: expect.stringMatching(/^B[\w-]{86}$/), auth: expect.stringMatching(/^[\w-]{22}$/) },
      });
    });
  });

  test.describe("on an iPhone, in Safari rather than the installed app", () => {
    test.use({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1" });

    test("suggests adding the app to the Home Screen instead of a button that can't work", async ({ page, api, signIn }) => {
      await fakePush(page, { noPush: true });
      api.json("GET", "elections/results", openResults());
      await signIn();
      await page.goto("/view-results?electionId=e1");
      await expect(page.getByText("add this app to your Home Screen")).toBeVisible();
      await expect(notifyButton(page)).toHaveCount(0);
    });
  });

  test("other browsers without Web Push just don't show it", async ({ page, api, signIn }) => {
    await fakePush(page, { noPush: true });
    api.json("GET", "elections/results", openResults());
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByRole("button", { name: "Vote" })).toBeVisible();
    await expect(notifyButton(page)).toHaveCount(0);
    await expect(page.getByText("Home Screen")).toHaveCount(0);
  });
});
