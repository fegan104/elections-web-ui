import { test, expect, makeElection } from "./support/fixtures";
import type { Page } from "@playwright/test";

const available = (page: Page) => page.locator("h4", { hasText: "Available Candidates" }).locator("..").locator("li");
const ballot = (page: Page) => page.locator("h4", { hasText: "Your Ballot" }).locator("..").locator("ul li");
const castVote = (page: Page) => page.getByRole("button", { name: "Cast Vote" });

test.describe("Voting", () => {
  test.beforeEach(async ({ api }) => {
    api.json("GET", "elections/e1", makeElection());
  });

  test("signed-out voters see the candidates and links to sign in that keep the election", async ({ page }) => {
    await page.goto("/vote?electionId=e1");
    await expect(available(page)).toHaveText(["Alice", "Bob", "Carmen", "Dmitri"]);
    await expect(page.getByText("You must be signed in to cast a ballot.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Create an Account" })).toHaveAttribute("href", "/sign-up?electionId=e1");
    await expect(page.locator('a[href="/sign-in?electionId=e1"]')).toBeVisible();
    await expect(castVote(page)).toBeHidden();
  });

  test("an unknown election shows a not-found message", async ({ page, api }) => {
    api.status("GET", "elections/missing", 404);
    await page.goto("/vote?electionId=missing");
    await expect(page.getByText("Hmmn we can't find that election")).toBeVisible({ timeout: 15_000 });
  });

  test("a voting link without an electionId shows the not-found message right away", async ({ page, api }) => {
    await page.goto("/vote");
    await expect(page.getByText("Hmmn we can't find that election")).toBeVisible();
    expect(api.calls("GET", "elections/e1")).toHaveLength(0);
  });

  test("clicking candidates builds the ballot in order; clicking again or ❌ removes them", async ({ page, signIn }) => {
    await signIn();
    await page.goto("/vote?electionId=e1");
    await expect(castVote(page)).toBeDisabled();

    await available(page).filter({ hasText: "Carmen" }).click();
    await available(page).filter({ hasText: "Alice" }).click();
    await available(page).filter({ hasText: "Bob" }).click();
    await expect(ballot(page)).toHaveText(["Carmen❌", "Alice❌", "Bob❌"]);
    await expect(available(page).filter({ hasText: "Alice" })).toHaveClass(/bg-green-300/);
    await expect(castVote(page)).toBeEnabled();

    // Clicking a selected candidate again removes it.
    await available(page).filter({ hasText: "Alice" }).click();
    await expect(ballot(page)).toHaveText(["Carmen❌", "Bob❌"]);
    await expect(available(page).filter({ hasText: "Alice" })).not.toHaveClass(/bg-green-300/);

    // The ❌ button removes it too.
    await ballot(page).filter({ hasText: "Carmen" }).getByRole("button", { name: "❌", exact: true }).click();
    await expect(ballot(page)).toHaveText(["Bob❌"]);
  });

  test("ballot order can be changed with the keyboard", async ({ page, signIn }) => {
    await signIn();
    await page.goto("/vote?electionId=e1");
    for (const name of ["Alice", "Bob", "Carmen"]) await available(page).filter({ hasText: name }).click();

    await ballot(page).filter({ hasText: "Alice" }).locator("[role=button]").focus();
    // dnd-kit measures between key presses, so give each step a moment.
    for (const key of ["Space", "ArrowDown", "ArrowDown", "Space"]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(150);
    }
    await expect(ballot(page)).toHaveText(["Bob❌", "Carmen❌", "Alice❌"]);
  });

  test("casting a vote sends ranks 1..n in ballot order and shows a confirmation", async ({ page, api, signIn }) => {
    api.on("POST", "elections/vote", (route) => route.fulfill({ status: 200, body: "" }));
    await signIn();
    await page.goto("/vote?electionId=e1");
    await available(page).filter({ hasText: "Dmitri" }).click();
    await available(page).filter({ hasText: "Bob" }).click();
    await castVote(page).click();

    await expect(page.getByText("Your ballot was submitted successfully")).toBeVisible();
    const request = api.calls("POST", "elections/vote")[0];
    expect(new URL(request.url()).searchParams.get("electionId")).toBe("e1");
    expect(request.postDataJSON()).toEqual([{ candidateId: "d", rank: 1 }, { candidateId: "b", rank: 2 }]);
    expect(request.headers()["authorization"]).toMatch(/^Bearer ey/);

    await page.getByRole("button", { name: "View election results" }).click();
    await expect(page).toHaveURL(/\/view-results\?electionId=e1/);
  });

  test("a rejected vote shows an error and keeps the ballot so the voter can retry", async ({ page, api, signIn }) => {
    api.status("POST", "elections/vote", 409);
    await signIn();
    await page.goto("/vote?electionId=e1");
    await available(page).filter({ hasText: "Alice" }).click();
    await castVote(page).click();
    await expect(page.getByText("There was a problem submitting youre ballot. Try again.")).toBeVisible();
    await expect(ballot(page)).toHaveText(["Alice❌"]);
    await expect(castVote(page)).toBeEnabled();
  });
});
