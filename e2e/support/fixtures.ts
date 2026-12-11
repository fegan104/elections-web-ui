/* eslint-disable react-hooks/rules-of-hooks -- Playwright fixtures call `use`, which is not a React hook. */
import { test as base, expect, Page, Request, Route } from "@playwright/test";
import type { Election, ElectionWinnersResponse } from "../../src/data/model/models";

/** The production build talks to this API (see .env.production). Every call is intercepted. */
export const API = "https://elections.frankegan.com/api/v1/";

export const TEST_USER = { uid: "user-1", email: "voter@example.com", password: "correct-horse" };
/** The signed-in person's account in the elections API (GET users/authenticated). */
export const CURRENT_USER = { id: "me", name: "Test Voter" };

function base64url(value: object) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

/** An unsigned JWT with the claims the Firebase SDK reads. The SDK never verifies the signature. */
export function fakeIdToken(uid = TEST_USER.uid, email = TEST_USER.email) {
  const now = Math.floor(Date.now() / 1000);
  return [
    base64url({ alg: "RS256", typ: "JWT" }),
    base64url({ sub: uid, user_id: uid, email, iat: now, exp: now + 3600, auth_time: now, firebase: { sign_in_provider: "password" } }),
    "signature",
  ].join(".");
}

type ApiHandler = (route: Route, request: Request) => Promise<void> | void;

/**
 * Mocks the Firebase Auth REST API (identitytoolkit / securetoken) with a single account.
 * Records every auth call so tests can assert on them.
 */
export class FakeFirebaseAuth {
  calls: { method: string; body: Record<string, unknown> }[] = [];
  /** Server error code to return from accounts:signUp, e.g. "EMAIL_EXISTS". */
  signUpError: string | null = null;

  constructor(private page: Page) {}

  async install() {
    await this.page.route("https://identitytoolkit.googleapis.com/**", (route) => this.handle(route));
    await this.page.route("https://securetoken.googleapis.com/**", (route) =>
      route.fulfill({ json: { access_token: fakeIdToken(), id_token: fakeIdToken(), refresh_token: "refresh", expires_in: "3600", token_type: "Bearer", user_id: TEST_USER.uid } }),
    );
  }

  private error(route: Route, message: string) {
    return route.fulfill({ status: 400, json: { error: { code: 400, message, errors: [{ message, domain: "global", reason: "invalid" }] } } });
  }

  private session(email: string) {
    return { localId: TEST_USER.uid, email, idToken: fakeIdToken(TEST_USER.uid, email), refreshToken: "refresh", expiresIn: "3600" };
  }

  private async handle(route: Route) {
    const url = new URL(route.request().url());
    const method = url.pathname.split("/").pop() ?? "";
    const body = (route.request().postDataJSON() ?? {}) as Record<string, unknown>;
    this.calls.push({ method, body });

    switch (method) {
      case "accounts:signInWithPassword":
        if (body.email !== TEST_USER.email || body.password !== TEST_USER.password) {
          return this.error(route, "INVALID_LOGIN_CREDENTIALS");
        }
        return route.fulfill({ json: { kind: "identitytoolkit#VerifyPasswordResponse", registered: true, displayName: "", ...this.session(TEST_USER.email) } });
      case "accounts:signUp":
        if (this.signUpError) return this.error(route, this.signUpError);
        return route.fulfill({ json: { kind: "identitytoolkit#SignupNewUserResponse", ...this.session(String(body.email)) } });
      case "accounts:lookup":
        return route.fulfill({
          json: {
            users: [{ localId: TEST_USER.uid, email: TEST_USER.email, emailVerified: false, displayName: "Test Voter", providerUserInfo: [], validSince: "0", lastLoginAt: "0", createdAt: "0" }],
          },
        });
      case "accounts:sendOobCode":
        return route.fulfill({ json: { email: body.email } });
      case "accounts:update":
        return route.fulfill({ json: { localId: TEST_USER.uid, email: body.email ?? TEST_USER.email, displayName: body.displayName, providerUserInfo: [] } });
      default:
        return route.fulfill({ json: {} });
    }
  }
}

/**
 * Mocks the elections API. Tests register handlers per endpoint; anything unhandled fails loudly
 * with a 599 so a missing mock is obvious. Every request is recorded.
 */
export class FakeElectionsApi {
  requests: Request[] = [];
  private handlers: { match: (url: URL, method: string) => boolean; handler: ApiHandler }[] = [];

  constructor(private page: Page) {}

  async install() {
    await this.page.route(`${API}**`, async (route, request) => {
      this.requests.push(request);
      const url = new URL(request.url());
      const found = [...this.handlers].reverse().find((h) => h.match(url, request.method()));
      if (!found) return route.fulfill({ status: 599, body: `No mock for ${request.method()} ${url.pathname}` });
      return found.handler(route, request);
    });
  }

  /** Register a handler for `METHOD path` (path relative to the API root, query string ignored). */
  on(method: string, path: string, handler: ApiHandler) {
    this.handlers.push({ match: (url, m) => m === method && url.pathname === new URL(path, API).pathname, handler });
  }

  json(method: string, path: string, json: unknown, status = 200) {
    this.on(method, path, (route) => route.fulfill({ status, json }));
  }

  status(method: string, path: string, status: number) {
    this.on(method, path, (route) => route.fulfill({ status, body: "" }));
  }

  /** Requests whose path (relative to the API root) matches. */
  calls(method: string, path: string) {
    const pathname = new URL(path, API).pathname;
    return this.requests.filter((r) => r.method() === method && new URL(r.url()).pathname === pathname);
  }
}

type Fixtures = {
  auth: FakeFirebaseAuth;
  api: FakeElectionsApi;
  /** Signs in through the real sign-in page and waits until the app shows the signed-in header. */
  signIn: () => Promise<void>;
  pageErrors: Error[];
};

export const test = base.extend<Fixtures>({
  pageErrors: async ({ page }, use) => {
    const errors: Error[] = [];
    page.on("pageerror", (e) => errors.push(e));
    await use(errors);
  },
  auth: async ({ page }, use) => {
    // Analytics and Google fonts/tag manager are irrelevant to behaviour; keep tests offline.
    await page.route(/googletagmanager\.com|google-analytics\.com|firebase\.googleapis\.com|firebaseinstallations\.googleapis\.com/, (route) => route.abort());
    const auth = new FakeFirebaseAuth(page);
    await auth.install();
    await use(auth);
  },
  api: async ({ page, auth }, use) => {
    void auth; // ensure Firebase is mocked before any page loads
    const api = new FakeElectionsApi(page);
    await api.install();
    // Signed-in home page lists elections; default to none.
    api.status("GET", "elections", 204);
    api.json("GET", "users/authenticated", CURRENT_USER);
    await use(api);
  },
  signIn: async ({ page, api }, use) => {
    void api;
    await use(async () => {
      await page.goto("/sign-in");
      await signInViaForm(page, TEST_USER.email, TEST_USER.password);
      await expect(page.getByRole("button", { name: "Sign Out" })).toBeVisible();
    });
  },
});

export { expect };

export async function signInViaForm(page: Page, email: string, password: string) {
  const inputs = page.locator("form input");
  await inputs.nth(0).fill(email);
  await inputs.nth(1).fill(password);
  await page.getByRole("button", { name: "Sign In", exact: true }).last().click();
}

// ============ Test data ============

const candidate = (id: string, name: string) => ({ id, electionId: "e1", name });
export const ALICE = candidate("a", "Alice");
export const BOB = candidate("b", "Bob");
export const CARMEN = candidate("c", "Carmen");
export const DMITRI = candidate("d", "Dmitri");

export function makeElection(overrides: Partial<Election> = {}): Election {
  return { id: "e1", name: "Board election", isOpen: true, candidates: [ALICE, BOB, CARMEN, DMITRI], voters: [], administrators: ["someone-else"], ...overrides };
}

type Row = [typeof ALICE, number];
const round = (n: number, quota: number, action: string, exhausted: number, winners: Row[], candidates: Row[]) => ({
  roundNumber: n, quota, action, exhausted,
  winners: winners.map(([c, votes]) => ({ candidate: c, votes })),
  candidates: candidates.map(([c, votes]) => ({ candidate: c, votes })),
});

/** A 4-round, 2-seat count with quota 34: Alice elected in round 1, Dmitri eliminated, Bob elected last. */
export const FOUR_ROUNDS = [
  round(1, 34, "DistributeSurplus", 0, [[ALICE, 40]], [[BOB, 30], [CARMEN, 20], [DMITRI, 10]]),
  round(2, 34, "RedistributeLoser", 0, [[ALICE, 40]], [[BOB, 33], [CARMEN, 21], [DMITRI, 12]]),
  round(3, 34, "RedistributeLoser", 3, [[ALICE, 40]], [[BOB, 36], [CARMEN, 27]]),
  round(4, 34, "FinishCounting", 5, [[ALICE, 40], [BOB, 36]], [[CARMEN, 25]]),
];

/** Closed 2-seat results. Without `numWinners` the election is one created before seats were stored. */
export function closedResults(overrides: Partial<Election> = {}): ElectionWinnersResponse {
  return {
    election: makeElection({ isOpen: false, voters: ["u1", "u2"], ...overrides }),
    voters: [{ id: "u1", name: "Pat" }, { id: "u2", name: "" }],
    voteCountingResponse: { winners: [{ candidate: ALICE, votes: 40 }, { candidate: BOB, votes: 36 }], exhausted: 5, rounds: FOUR_ROUNDS },
  };
}

export function openResults(overrides: Partial<Election> = {}): ElectionWinnersResponse {
  return { election: makeElection({ isOpen: true, voters: ["u1"], ...overrides }), voters: [{ id: "u1", name: "Pat" }], voteCountingResponse: null };
}
