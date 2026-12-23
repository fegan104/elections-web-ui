import { test, expect, makeElection, openResults, closedResults, CURRENT_USER, ALICE, BOB, CARMEN, FakeElectionsApi, electionNameInput } from "./support/fixtures";
import type { Page } from "@playwright/test";

const refreshing = (page: Page) => page.getByRole("progressbar", { name: "Checking for updates" });
const savedCache = (page: Page) => page.evaluate(() => localStorage.getItem("cascade.queryCache") ?? "");

/** Makes an endpoint hang, like a server that is still starting, until the returned function is called. */
function coldStart(api: FakeElectionsApi, path: string, json: unknown) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  api.on("GET", path, async (route) => {
    await released;
    await route.fulfill({ json });
  });
  return release;
}

test.describe("Saved elections while the server wakes up", () => {
  test("the elections list shows a progress bar until the fresh list arrives", async ({ page, api, signIn }) => {
    api.json("GET", "elections", [makeElection({ name: "Open poll" })]);
    await signIn();
    await expect(page.getByText("Open poll")).toBeVisible();
    await expect(refreshing(page)).toHaveCount(0);
    await expect.poll(() => savedCache(page)).toContain("Open poll");

    const release = coldStart(api, "elections", [makeElection({ name: "Renamed poll" })]);
    await page.reload();
    await expect(page.getByText("Open poll")).toBeVisible();
    await expect(refreshing(page)).toBeVisible();

    release();
    await expect(page.getByText("Renamed poll")).toBeVisible();
    await expect(refreshing(page)).toHaveCount(0);
  });

  test("a results page opened before shows at once, with the admin's actions, then updates", async ({ page, api, signIn }) => {
    const mine = { administrators: [CURRENT_USER.id] };
    api.json("GET", "elections/guest-voters", []);
    api.json("GET", "elections/results", openResults(mine));
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByTestId("turnout-count")).toHaveText("1");
    await expect.poll(() => savedCache(page)).toContain("election-results");
    await expect.poll(() => savedCache(page)).toContain("current-user");

    const release = coldStart(api, "elections/results", closedResults(mine));
    const releaseUser = coldStart(api, "users/authenticated", CURRENT_USER);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Board election" })).toBeVisible();
    await expect(page.getByTestId("turnout-count")).toHaveText("1");
    await expect(refreshing(page)).toBeVisible();

    release();
    releaseUser();
    await expect(page.getByRole("list", { name: "Winners" })).toContainText("Alice");
    await expect(refreshing(page)).toHaveCount(0);
  });

  test("turnout polling doesn't flash the progress bar", async ({ page, api, signIn }) => {
    await page.clock.install();
    api.json("GET", "elections/guest-voters", []);
    api.json("GET", "elections/results", openResults({ administrators: [CURRENT_USER.id] }));
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByTestId("turnout-count")).toBeVisible();
    const before = api.calls("GET", "elections/results").length;

    coldStart(api, "elections/results", null);
    await page.clock.runFor(16_000);
    await expect.poll(() => api.calls("GET", "elections/results").length).toBeGreaterThan(before);
    await expect(refreshing(page)).toHaveCount(0);
  });

  test("a ballot can be started on the saved election and follows changes from the refresh", async ({ page, api, signIn }) => {
    api.json("GET", "elections/e1", makeElection({ candidates: [ALICE, BOB, CARMEN] }));
    await signIn();
    await page.goto("/vote?electionId=e1");
    await expect(page.getByRole("button", { name: "Alice", exact: true })).toBeVisible();
    await expect.poll(() => savedCache(page)).toContain("Carmen");

    const release = coldStart(api, "elections/e1", makeElection({ candidates: [{ ...ALICE, name: "Alicia" }, CARMEN] }));
    await page.reload();
    await page.getByRole("button", { name: "Bob", exact: true }).click();
    await page.getByRole("button", { name: "Alice", exact: true }).click();
    await expect(refreshing(page)).toBeVisible();
    const ballot = page.getByRole("list", { name: "Your ranking" }).locator("li span.break-words");
    await expect(ballot).toHaveText(["Bob", "Alice"]);

    release();
    await expect(ballot).toHaveText(["Alicia"]);
    await expect(refreshing(page)).toHaveCount(0);
  });

  test("voting on an election from the list doesn't wait for it to load", async ({ page, api, signIn }) => {
    api.json("GET", "elections", [makeElection()]);
    const release = coldStart(api, "elections/e1", makeElection());
    await signIn();
    await page.getByRole("button", { name: "Vote", exact: true }).click();
    await expect(page.getByRole("button", { name: "Alice", exact: true })).toBeVisible();
    await expect(refreshing(page)).toBeVisible();
    release();
    await expect(refreshing(page)).toHaveCount(0);
  });

  test("the edit form waits for the latest version instead of starting from a saved one", async ({ page, api, signIn }) => {
    const mine = { administrators: [CURRENT_USER.id] };
    api.json("GET", "elections/e1", makeElection({ ...mine, name: "Old name" }));
    await signIn();
    await page.goto("/edit-election?electionId=e1");
    const name = electionNameInput(page);
    await expect(name).toHaveValue("Old name");
    await expect.poll(() => savedCache(page)).toContain("Old name");

    const release = coldStart(api, "elections/e1", makeElection({ ...mine, name: "New name" }));
    const asked = page.waitForRequest((r) => r.url().endsWith("/elections/e1"));
    await page.reload();
    await asked;
    await expect(name).toHaveCount(0);
    release();
    await expect(name).toHaveValue("New name");
  });

  test("if the refresh fails, the saved election stays with a way to retry", async ({ page, api, signIn }) => {
    api.json("GET", "elections/results", closedResults());
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByRole("list", { name: "Winners" })).toBeVisible();
    await expect.poll(() => savedCache(page)).toContain("election-results");

    api.status("GET", "elections/results", 500);
    await page.reload();
    await expect(page.getByText("Couldn't refresh. This may be out of date.")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("list", { name: "Winners" })).toBeVisible();

    api.json("GET", "elections/results", closedResults({ name: "Fresh election" }));
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByRole("heading", { name: "Fresh election" })).toBeVisible();
    await expect(page.getByText("Couldn't refresh")).toHaveCount(0);
  });

  test("signing out removes opened elections from the device, and signed-out visits save nothing", async ({ page, api, signIn }) => {
    api.json("GET", "elections/results", closedResults());
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect.poll(() => savedCache(page)).toContain("Board election");

    await page.getByRole("button", { name: "Sign Out" }).click();
    await expect(page.getByRole("button", { name: "Sign In", exact: true })).toBeVisible();
    await expect.poll(() => savedCache(page)).not.toContain("Board election");

    await page.reload();
    await expect(page.getByRole("list", { name: "Winners" })).toBeVisible();
    await page.waitForTimeout(500); // longer than the save throttle
    expect(await savedCache(page)).not.toContain("Board election");
  });
});
