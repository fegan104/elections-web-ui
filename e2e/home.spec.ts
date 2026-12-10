import { test, expect, makeElection } from "./support/fixtures";

test.describe("Home page", () => {
  test("signed-out visitors see the landing page with sign-up and about links", async ({ page, api }) => {
    void api;
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Run Fair Elections with STV" })).toBeVisible();
    await page.getByRole("button", { name: "Learn how STV works in detail" }).click();
    await expect(page).toHaveURL(/\/about/);
  });

  test("signed-in users see their elections with Vote only on open ones", async ({ page, api, signIn }) => {
    api.json("GET", "elections", [
      makeElection({ id: "open-1", name: "Open poll", isOpen: true, voters: ["u1", "u2"] }),
      makeElection({ id: "closed-1", name: "Closed poll", isOpen: false }),
    ]);
    await signIn();

    const open = page.locator("div.bg-primary-container", { hasText: "Open poll" });
    const closed = page.locator("div.bg-primary-container", { hasText: "Closed poll" });
    await expect(open).toContainText("Status: Open");
    await expect(open).toContainText("Voters: 2 total votes");
    await expect(open).toContainText("Alice");
    await expect(closed).toContainText("Status: Closed");

    await expect(open.getByRole("link", { name: "Vote" })).toBeVisible();
    await expect(open.getByRole("link", { name: "Vote" })).toHaveAttribute("href", "/vote?electionId=open-1");
    await expect(closed.getByRole("link", { name: "Vote" })).toBeHidden();
    await expect(closed.getByRole("link", { name: "View Results" })).toHaveAttribute("href", "/view-results?electionId=closed-1");
  });

  test("the elections request carries the user's ID token", async ({ api, signIn }) => {
    api.json("GET", "elections", []);
    await signIn();
    await expect.poll(() => api.calls("GET", "elections").length).toBeGreaterThan(0);
    expect(api.calls("GET", "elections").at(-1)!.headers()["authorization"]).toMatch(/^Bearer ey/);
  });

  test("a user with no elections (204) sees an empty list, not an error", async ({ page, api, signIn }) => {
    api.status("GET", "elections", 204);
    await signIn();
    await expect(page.getByRole("heading", { name: "Elections", exact: true })).toBeVisible();
    await expect(page.locator("div.bg-primary-container")).toHaveCount(0);
    await expect(page.getByText(/HTTP error/)).toHaveCount(0);
  });

  test("an API error loading elections is shown", async ({ page, api, signIn }) => {
    api.status("GET", "elections", 500);
    await signIn();
    await expect(page.getByText("HTTP error! status: 500")).toBeVisible({ timeout: 15_000 });
  });

  test("the sidebar links to create an election", async ({ page, api }) => {
    void api;
    await page.goto("/");
    await page.getByRole("button", { name: "Create an Election" }).click();
    await expect(page).toHaveURL(/\/create-election/);
  });
});

test.describe("About page", () => {
  test("renders without errors", async ({ page, api, pageErrors }) => {
    void api;
    await page.goto("/about");
    await expect(page.locator("main, h1, h2").first()).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});

test.describe("Profile page", () => {
  test("asks signed-out visitors to log in", async ({ page, api }) => {
    void api;
    await page.goto("/profile");
    await expect(page.getByText("You must be logged in to edit your profile.")).toBeVisible();
  });

  test("pre-fills the signed-in user's details and saves a new display name", async ({ page, signIn, auth }) => {
    await signIn();
    await page.goto("/profile");
    const inputs = page.locator("main input");
    await expect(inputs.nth(1)).toHaveValue("voter@example.com");
    await inputs.nth(0).fill("Frankie");
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("Profile updated successfully.")).toBeVisible();
    expect(auth.calls.find((c) => c.method === "accounts:update")?.body.displayName).toBe("Frankie");
  });
});

test.describe("Unknown routes", () => {
  test("show the 404 page", async ({ page }) => {
    const response = await page.goto("/does-not-exist");
    expect(response?.status()).toBe(404);
  });
});
