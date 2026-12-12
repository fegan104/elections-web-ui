import { test, expect, makeElection, CURRENT_USER } from "./support/fixtures";
import type { Page } from "@playwright/test";

const available = (page: Page) => page.locator("h4", { hasText: "Available Candidates" }).locator("..").locator("li button");
const ballot = (page: Page) => page.getByRole("list", { name: "Your ranking" }).locator("li");
/** Candidate names on the ballot, in ranked order. */
const ballotNames = (page: Page) => ballot(page).locator("span.break-words");
const castVote = (page: Page) => page.getByRole("button", { name: "Cast Vote" });
const reviewDialog = (page: Page) => page.getByRole("dialog", { name: "Review your ballot" });
/** Casts the ballot: opens the review step, then confirms it. */
async function submitBallot(page: Page, confirm = "Submit ballot") {
  await castVote(page).or(page.getByRole("button", { name: "Update Vote" })).click();
  await reviewDialog(page).getByRole("button", { name: confirm }).click();
}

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
    await expect(page.getByText("We can't find that election")).toBeVisible({ timeout: 15_000 });
  });

  test("a voting link without an electionId shows the not-found message right away", async ({ page, api }) => {
    await page.goto("/vote");
    await expect(page.getByText("We can't find that election")).toBeVisible();
    expect(api.calls("GET", "elections/e1")).toHaveLength(0);
  });

  test("clicking candidates builds a numbered ballot in order; clicking again or Remove takes them off", async ({ page, signIn }) => {
    await signIn();
    await page.goto("/vote?electionId=e1");
    await expect(castVote(page)).toBeDisabled();

    await available(page).filter({ hasText: "Carmen" }).click();
    await available(page).filter({ hasText: "Alice" }).click();
    await available(page).filter({ hasText: "Bob" }).click();
    await expect(ballotNames(page)).toHaveText(["Carmen", "Alice", "Bob"]);
    await expect(ballot(page).locator("[aria-hidden=true].rounded-full")).toHaveText(["1", "2", "3"]);
    await expect(available(page).filter({ hasText: "Alice" })).toHaveAttribute("aria-pressed", "true");
    await expect(available(page).filter({ hasText: "Alice" })).toContainText("#2");
    await expect(castVote(page)).toBeEnabled();

    // Clicking a selected candidate again removes it.
    await available(page).filter({ hasText: "Alice" }).click();
    await expect(ballotNames(page)).toHaveText(["Carmen", "Bob"]);
    await expect(available(page).filter({ hasText: "Alice" })).toHaveAttribute("aria-pressed", "false");

    // The Remove button takes it off too.
    await page.getByRole("button", { name: "Remove Carmen" }).click();
    await expect(ballotNames(page)).toHaveText(["Bob"]);
  });

  test("the arrow buttons reorder the ballot and are disabled at the ends", async ({ page, signIn }) => {
    await signIn();
    await page.goto("/vote?electionId=e1");
    for (const name of ["Alice", "Bob", "Carmen"]) await available(page).filter({ hasText: name }).click();
    await expect(page.getByRole("button", { name: "Move Alice up" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Move Carmen down" })).toBeDisabled();

    await page.getByRole("button", { name: "Move Carmen up" }).click();
    await expect(ballotNames(page)).toHaveText(["Alice", "Carmen", "Bob"]);
    await page.getByRole("button", { name: "Move Alice down" }).click();
    await expect(ballotNames(page)).toHaveText(["Carmen", "Alice", "Bob"]);
    await expect(available(page).filter({ hasText: "Carmen" })).toContainText("#1");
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
    await expect(ballotNames(page)).toHaveText(["Bob", "Carmen", "Alice"]);
  });

  test("casting a vote sends ranks 1..n in ballot order and shows a confirmation", async ({ page, api, signIn }) => {
    api.on("POST", "elections/vote", (route) => route.fulfill({ status: 200, body: "" }));
    await signIn();
    await page.goto("/vote?electionId=e1");
    await available(page).filter({ hasText: "Dmitri" }).click();
    await available(page).filter({ hasText: "Bob" }).click();
    await submitBallot(page);

    await expect(page.getByText("Your ballot was submitted")).toBeVisible();
    const request = api.calls("POST", "elections/vote")[0];
    expect(new URL(request.url()).searchParams.get("electionId")).toBe("e1");
    expect(request.postDataJSON()).toEqual([{ candidateId: "d", rank: 1 }, { candidateId: "b", rank: 2 }]);
    expect(request.headers()["authorization"]).toMatch(/^Bearer ey/);

    await page.getByRole("button", { name: "View election results" }).click();
    await expect(page).toHaveURL(/\/view-results\?electionId=e1/);
  });

  test("a failed vote shows an error and keeps the ballot so the voter can retry", async ({ page, api, signIn }) => {
    api.status("POST", "elections/vote", 500);
    await signIn();
    await page.goto("/vote?electionId=e1");
    await available(page).filter({ hasText: "Alice" }).click();
    await submitBallot(page);
    await expect(page.getByText("There was a problem submitting your ballot. Try again.")).toBeVisible();
    await expect(ballotNames(page)).toHaveText(["Alice"]);
    await expect(castVote(page)).toBeEnabled();
  });

  test("an invalid ballot shows the API's reason", async ({ page, api, signIn }) => {
    api.json("POST", "elections/vote", { error: "invalid_ballot", message: "Each candidate can only be ranked once." }, 400);
    await signIn();
    await page.goto("/vote?electionId=e1");
    await available(page).filter({ hasText: "Alice" }).click();
    await submitBallot(page);
    await expect(page.getByRole("alert").filter({ hasText: "Each candidate" })).toHaveText("Each candidate can only be ranked once.");
  });

  test("a vote the API says is a repeat switches to the already-voted message", async ({ page, api, signIn }) => {
    api.json("POST", "elections/vote", { error: "already_voted", message: "You've already voted in this election." }, 409);
    await signIn();
    await page.goto("/vote?electionId=e1");
    await available(page).filter({ hasText: "Alice" }).click();
    await submitBallot(page);
    await expect(page.getByText("You've already voted in this election")).toBeVisible();
    await expect(castVote(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Change my vote" })).toHaveCount(0);
  });

  test("someone whose ballot can't be changed is told they already voted instead of getting a ballot", async ({ page, api, signIn }) => {
    api.json("GET", "elections/e1", makeElection({ voters: [CURRENT_USER.id] }));
    // A ballot cast before votes could be changed.
    api.json("GET", "elections/ballot", { hasVoted: true, canChange: false, rankings: [] });
    await signIn();
    await page.goto("/vote?electionId=e1");
    await expect(page.getByText("You've already voted in this election")).toBeVisible();
    await expect(page.getByRole("button", { name: "View election results" })).toBeVisible();
    await expect(page.getByText("Available Candidates")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Change my vote" })).toHaveCount(0);
  });

  test("a closed election says so instead of showing a ballot", async ({ page, api }) => {
    api.json("GET", "elections/e1", makeElection({ isOpen: false }));
    await page.goto("/vote?electionId=e1");
    await expect(page.getByText("This election is closed")).toBeVisible();
    await expect(page.getByText("Available Candidates")).toHaveCount(0);
  });

  test("the ballot shows the election's name and seats", async ({ page, api }) => {
    api.json("GET", "elections/e1", makeElection({ numWinners: 2 }));
    await page.goto("/vote?electionId=e1");
    await expect(page.getByRole("heading", { name: "Board election" })).toBeVisible();
    await expect(page.getByText("2 seats to fill.")).toBeVisible();
  });
});
