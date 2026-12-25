import { test, expect, signInViaForm, TEST_USER } from "./support/fixtures";

test.describe("Sign in", () => {
  test("signs in with valid credentials and lands on the elections list", async ({ page, signIn }) => {
    await signIn();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Elections", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign In" })).toHaveCount(0);
  });

  test("shows an error for a wrong password and stays signed out", async ({ page, api }) => {
    void api;
    await page.goto("/sign-in");
    await signInViaForm(page, TEST_USER.email, "wrong-password");
    await expect(page.getByText("auth/invalid-credential")).toBeVisible();
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(page.getByRole("button", { name: "Sign Out" })).toHaveCount(0);
  });

  test("returns to the ballot after signing in from a voting link", async ({ page, api }) => {
    api.json("GET", "elections/e1", { id: "e1", name: "Board election", isOpen: true, candidates: [], voters: [] });
    await page.goto("/sign-in?electionId=e1");
    await signInViaForm(page, TEST_USER.email, TEST_USER.password);
    await expect(page).toHaveURL(/\/vote\?electionId=e1/);
  });

  test("Reset Password is disabled until an email is entered, then sends a reset email", async ({ page, api, auth }) => {
    void api;
    await page.goto("/sign-in");
    const reset = page.getByRole("button", { name: "Reset Password" });
    await expect(reset).toBeDisabled();
    await page.locator("form input").first().fill(TEST_USER.email);
    await expect(reset).toBeEnabled();
    await reset.click();
    await expect.poll(() => auth.calls.some((c) => c.method === "accounts:sendOobCode" && c.body.email === TEST_USER.email)).toBe(true);
  });

  test("password visibility toggle reveals and hides the password", async ({ page, api }) => {
    void api;
    await page.goto("/sign-in");
    const password = page.locator("form input").nth(1);
    await password.fill("secret");
    await expect(password).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(password).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: "Hide password" }).click();
    await expect(password).toHaveAttribute("type", "password");
  });

  test("an already signed-in user visiting /sign-in is sent home", async ({ page, signIn }) => {
    await signIn();
    await page.goto("/sign-in");
    await expect(page).toHaveURL(/localhost:3100\/$/);
  });
});

test.describe("Sign out", () => {
  test("signing out returns the header to Sign In / Sign Up and shows the landing page", async ({ page, signIn }) => {
    await signIn();
    await page.getByRole("button", { name: "Sign Out" }).click();
    await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Run Fair Elections with STV" })).toBeVisible();
  });
});

test.describe("Sign up", () => {
  async function fillSignUp(page: import("@playwright/test").Page, email: string, password: string, confirm: string, name = "Ada Lovelace") {
    await page.getByLabel("Display Name").fill(name);
    const inputs = page.locator("form input");
    await inputs.nth(1).fill(email);
    await inputs.nth(2).fill(password);
    await inputs.nth(3).fill(confirm);
    await page.getByRole("button", { name: "Create Account" }).click();
  }

  test("creates the Firebase account, then registers it with the API using the ID token", async ({ page, api, auth }) => {
    api.on("POST", "users/create", (route) => route.fulfill({ status: 200, body: "" }));
    await page.goto("/sign-up");
    await fillSignUp(page, "new@example.com", "pw123456", "pw123456", "  Ada Lovelace ");

    await expect.poll(() => api.calls("POST", "users/create").length).toBe(1);
    const request = api.calls("POST", "users/create")[0];
    expect(request.headers()["authorization"]).toMatch(/^Bearer ey/);
    expect(auth.calls.find((c) => c.method === "accounts:signUp")?.body.email).toBe("new@example.com");
    // The name is saved before the API is told, with spaces around it dropped.
    expect(auth.calls.find((c) => c.method === "accounts:update")?.body.displayName).toBe("Ada Lovelace");
    // A new account is signed in and redirected home.
    await expect(page).toHaveURL(/localhost:3100\/$/);
  });

  test("a display name is required, and spaces don't count", async ({ page, api, auth }) => {
    await page.goto("/sign-up");
    await fillSignUp(page, "new@example.com", "pw123456", "pw123456", "");
    expect(await page.getByLabel("Display Name").evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
    await fillSignUp(page, "new@example.com", "pw123456", "pw123456", "   ");
    await expect(page.getByText("Enter a display name")).toBeVisible();
    expect(auth.calls.filter((c) => c.method === "accounts:signUp")).toHaveLength(0);
    expect(api.calls("POST", "users/create")).toHaveLength(0);
  });

  test("mismatched passwords show an error and create nothing", async ({ page, api, auth }) => {
    await page.goto("/sign-up");
    await fillSignUp(page, "new@example.com", "pw123456", "different");
    await expect(page.getByText("Those passwords don't match")).toBeVisible();
    expect(auth.calls.filter((c) => c.method === "accounts:signUp")).toHaveLength(0);
    expect(api.calls("POST", "users/create")).toHaveLength(0);
  });

  test("an email that is already registered shows Firebase's error", async ({ page, api, auth }) => {
    void api;
    auth.signUpError = "EMAIL_EXISTS";
    await page.goto("/sign-up");
    await fillSignUp(page, TEST_USER.email, "pw123456", "pw123456");
    await expect(page.getByText("auth/email-already-in-use")).toBeVisible();
  });

  test("an API failure while registering shows the error and rolls back the Firebase account", async ({ page, api, auth }) => {
    api.status("POST", "users/create", 500);
    await page.goto("/sign-up");
    await fillSignUp(page, "new@example.com", "pw123456", "pw123456");
    await expect(page.getByText("HTTP error! status: 500")).toBeVisible();
    await expect(page).toHaveURL(/\/sign-up/);
    await expect.poll(() => auth.calls.some((c) => c.method === "accounts:delete")).toBe(true);
    await expect(page.getByRole("button", { name: "Sign Out" })).toHaveCount(0);
  });

  test("after a failed registration, retrying with the same details succeeds", async ({ page, api }) => {
    let attempts = 0;
    api.on("POST", "users/create", (route) => route.fulfill({ status: ++attempts === 1 ? 500 : 200, body: "" }));
    await page.goto("/sign-up");
    await fillSignUp(page, "new@example.com", "pw123456", "pw123456");
    await expect(page.getByText("HTTP error! status: 500")).toBeVisible();
    await page.getByRole("button", { name: "Create Account" }).click();
    await expect(page).toHaveURL(/localhost:3100\/$/);
    expect(attempts).toBe(2);
  });

  test("signing up from a voting link returns to the ballot", async ({ page, api }) => {
    api.on("POST", "users/create", (route) => route.fulfill({ status: 200, body: "" }));
    api.json("GET", "elections/e1", { id: "e1", name: "Board election", isOpen: true, candidates: [], voters: [] });
    await page.goto("/sign-up?electionId=e1");
    await fillSignUp(page, "new@example.com", "pw123456", "pw123456");
    await expect(page).toHaveURL(/\/vote\?electionId=e1/);
  });
});

