import { devices, Page } from "@playwright/test";
import { test, expect, API, GOOGLE_USER } from "./support/fixtures";

/**
 * "Continue with Google". Google's pages can't run in a test, so the Firebase SDK's helper iframe
 * (loaded through Google's `gapi`) is replaced by a fake that lets the test hand the SDK the
 * "signed in" event Google's page would send. Everything after that is the real SDK talking to the
 * mocked Firebase Auth REST API.
 */

/** Where the SDK sends the browser to start Google sign-in (the default auth domain, off the live site). */
const AUTH_HANDLER = /^https:\/\/scottish-stv\.firebaseapp\.com\/__\/auth\/handler\?/;

/** Stands in for gapi.iframes: records the SDK's auth event handler on window.__authEventHandler. */
function fakeGapi() {
  const w = window as unknown as Record<string, unknown>;
  const iframe = {
    restyle: async () => {},
    ping: () => Promise.resolve(),
    // The SDK's callback throws after reading the answer; real gapi swallows that.
    send: (_type: string, _data: unknown, cb: (r: unknown) => void) => {
      try {
        cb([{ webStorageSupport: true }]);
      } catch {}
    },
    register: (_name: string, handler: unknown) => {
      w.__authEventHandler = handler;
    },
  };
  w.gapi = {
    iframes: {
      Iframe: function Iframe() {},
      CROSS_ORIGIN_IFRAMES_FILTER: {},
      getContext: () => ({ open: (_options: unknown, ready: (f: typeof iframe) => Promise<unknown>) => ready(iframe) }),
    },
  };
}

async function stubGoogle(page: Page) {
  await page.addInitScript(fakeGapi);
  // context.route also covers the popup window.
  await page.context().route("https://scottish-stv.firebaseapp.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<title>Google sign-in</title>" }),
  );
  await page.route(/apis\.google\.com|accounts\.google\.com/, (route) => route.abort());
  await page.route("https://lh3.googleusercontent.com/**", (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#7b61ff"/></svg>' }),
  );
}

/** Sends the SDK the event Google's page sends once the person has picked their account. */
async function finishGoogleSignIn(page: Page, type: "signInViaPopup" | "signInViaRedirect", eventId: string | null) {
  await page.waitForFunction(() => "__authEventHandler" in window);
  await page.evaluate(
    ({ type, eventId }) => {
      const handler = (window as unknown as { __authEventHandler: (e: unknown) => unknown }).__authEventHandler;
      handler({
        authEvent: {
          type, eventId, sessionId: "session-1", postBody: null, tenantId: null, error: null,
          urlResponse: "https://scottish-stv.firebaseapp.com/__/auth/handler?state=ok#id_token=google",
        },
      });
    },
    { type, eventId },
  );
}

function handlerParams(url: string) {
  return new URL(url).searchParams;
}

test.describe("Continue with Google", () => {
  test.beforeEach(async ({ page, api }) => {
    void api;
    await stubGoogle(page);
  });

  test("is offered on both the sign-in and the sign-up page", async ({ page }) => {
    await page.goto("/sign-in");
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
    await expect(page.getByRole("separator", { name: "or" })).toBeVisible();
    await page.goto("/sign-up");
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  });

  test("signs in through a popup on desktop and shows the Google account", async ({ page, api, auth }) => {
    await page.goto("/sign-in");
    const popupPromise = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Continue with Google" }).click();
    const popup = await popupPromise;
    await expect.poll(() => popup.url()).toMatch(AUTH_HANDLER);
    const params = handlerParams(popup.url());
    expect(params.get("providerId")).toBe("google.com");
    expect(params.get("authType")).toBe("signInViaPopup");
    expect(JSON.parse(params.get("customParameters") ?? "{}")).toMatchObject({ prompt: "select_account" });

    await finishGoogleSignIn(page, "signInViaPopup", params.get("eventId"));

    await expect(page).toHaveURL(/localhost:3100\/$/);
    await expect(page.getByRole("img", { name: GOOGLE_USER.displayName })).toBeVisible();
    expect(auth.calls.some((c) => c.method === "accounts:signInWithIdp")).toBe(true);
    // The API is asked for the user's elections straight away (it registers new Google users itself).
    await expect.poll(() => api.calls("GET", "elections").length).toBeGreaterThan(0);
    // The returning-user hint is set, so the next visit opens on the elections list.
    expect(await page.evaluate(() => localStorage.getItem("cascade.signedInUid"))).toBe(GOOGLE_USER.uid);
    expect(api.requests.every((r) => r.url().startsWith(API))).toBe(true);
  });

  test("closing the popup leaves the person signed out with no error", async ({ page }) => {
    await page.goto("/sign-in");
    const popupPromise = page.waitForEvent("popup");
    const button = page.getByRole("button", { name: "Continue with Google" });
    await button.click();
    await (await popupPromise).close();
    await expect(button).toBeEnabled({ timeout: 15_000 });
    await expect(page.getByText(/Couldn't sign in/)).toHaveCount(0);
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("falls back to a redirect when the browser blocks the popup", async ({ page }) => {
    await page.addInitScript(() => {
      window.open = () => null;
    });
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await page.waitForURL(AUTH_HANDLER);
    expect(handlerParams(page.url()).get("authType")).toBe("signInViaRedirect");
  });

  test("redirects instead of using a popup in the installed app", async ({ page }) => {
    // Pretend to be the installed PWA (display-mode: standalone).
    await page.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (query: string) =>
        query.includes("display-mode: standalone") ? ({ ...real(query), matches: true, media: query } as MediaQueryList) : real(query);
    });
    let popups = 0;
    page.on("popup", () => popups++);
    await page.goto("/sign-in");
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await page.waitForURL(AUTH_HANDLER);
    expect(handlerParams(page.url()).get("authType")).toBe("signInViaRedirect");
    expect(popups).toBe(0);
  });

  test("shows a message when Google sign-in fails", async ({ page }) => {
    await page.goto("/sign-in");
    const popupPromise = page.waitForEvent("popup");
    await page.getByRole("button", { name: "Continue with Google" }).click();
    const popup = await popupPromise;
    await expect.poll(() => popup.url()).toMatch(AUTH_HANDLER);
    await page.evaluate((eventId) => {
      const handler = (window as unknown as { __authEventHandler: (e: unknown) => unknown }).__authEventHandler;
      handler({
        authEvent: {
          type: "signInViaPopup", eventId, sessionId: null, postBody: null, tenantId: null, urlResponse: null,
          error: { code: "auth/operation-not-allowed", message: "Google sign-in is turned off" },
        },
      });
    }, handlerParams(popup.url()).get("eventId"));
    await expect(page.getByText("Google sign-in isn't available right now.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  });
});

test.describe("Continue with Google on a phone", () => {
  const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];
  test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch });

  test("redirects to Google and comes back signed in to the ballot", async ({ page, api }) => {
    await stubGoogle(page);
    api.json("GET", "elections/e1", { id: "e1", name: "Board election", isOpen: true, candidates: [], voters: [], administrators: [], numWinners: 1 });
    await page.goto("/sign-up?electionId=e1");
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await page.waitForURL(AUTH_HANDLER);
    const params = handlerParams(page.url());
    expect(params.get("authType")).toBe("signInViaRedirect");
    expect(params.get("providerId")).toBe("google.com");
    expect(params.get("redirectUrl")).toBe("http://localhost:3100/sign-up?electionId=e1");

    // Google sends the person back to the page they started on.
    await page.goto(params.get("redirectUrl")!);
    await finishGoogleSignIn(page, "signInViaRedirect", params.get("eventId"));
    await expect(page).toHaveURL(/\/vote\?electionId=e1/);
    await expect(page.getByRole("img", { name: GOOGLE_USER.displayName })).toBeVisible();
  });
});
