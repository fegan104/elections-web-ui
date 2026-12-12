import { test, expect, makeElection, openResults, CURRENT_USER } from "./support/fixtures";
import type { Page } from "@playwright/test";

const available = (page: Page) => page.locator("h4", { hasText: "Available Candidates" }).locator("..").locator("li button");
const ballotNames = (page: Page) => page.getByRole("list", { name: "Your ranking" }).locator("li span.break-words");
const reviewDialog = (page: Page) => page.getByRole("dialog", { name: "Review your ballot" });

test.describe("Reviewing a ballot before it's sent", () => {
  test.beforeEach(async ({ api }) => {
    api.json("GET", "elections/e1", makeElection());
  });

  test("Cast Vote shows the ranking and the unranked candidates; Keep editing sends nothing", async ({ page, api, signIn }) => {
    api.on("POST", "elections/vote", (route) => route.fulfill({ status: 200, body: "" }));
    await signIn();
    await page.goto("/vote?electionId=e1");
    await available(page).filter({ hasText: "Carmen" }).click();
    await available(page).filter({ hasText: "Alice" }).click();
    await page.getByRole("button", { name: "Cast Vote" }).click();

    const dialog = reviewDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("list", { name: "Ballot to submit" }).locator("li")).toHaveText([/^1\s*1st choice: Carmen$/, /^2\s*2nd choice: Alice$/]);
    await expect(dialog.getByText("Not ranked: Bob, Dmitri.")).toBeVisible();

    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog).toBeHidden();
    expect(api.calls("POST", "elections/vote")).toHaveLength(0);
    await expect(ballotNames(page)).toHaveText(["Carmen", "Alice"]);

    // Escape also goes back to editing.
    await page.getByRole("button", { name: "Cast Vote" }).click();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    expect(api.calls("POST", "elections/vote")).toHaveLength(0);

    await page.getByRole("button", { name: "Cast Vote" }).click();
    await dialog.getByRole("button", { name: "Submit ballot" }).click();
    await expect(page.getByText("Your ballot was submitted")).toBeVisible();
    expect(api.calls("POST", "elections/vote")[0].postDataJSON()).toEqual([{ candidateId: "c", rank: 1 }, { candidateId: "a", rank: 2 }]);
  });

  test("a ballot that ranks everyone doesn't list unranked candidates", async ({ page, signIn }) => {
    await signIn();
    await page.goto("/vote?electionId=e1");
    for (const name of ["Alice", "Bob", "Carmen", "Dmitri"]) await available(page).filter({ hasText: name }).click();
    await page.getByRole("button", { name: "Cast Vote" }).click();
    await expect(reviewDialog(page).getByText("Not ranked")).toHaveCount(0);
  });
});

test.describe("Changing a vote", () => {
  test.beforeEach(async ({ api }) => {
    api.json("GET", "elections/e1", makeElection({ voters: [CURRENT_USER.id] }));
    api.json("GET", "elections/ballot", { hasVoted: true, canChange: true, rankings: [{ candidateId: "b", rank: 1 }, { candidateId: "d", rank: 2 }] });
    api.on("POST", "elections/vote", (route) => route.fulfill({ status: 200, body: "" }));
  });

  test("someone who voted can open their ballot, change it and send it again", async ({ page, api, signIn }) => {
    await signIn();
    await page.goto("/vote?electionId=e1");
    await expect(page.getByText("You've voted in this election")).toBeVisible();
    await expect(page.getByText("You can change your vote until the organizer closes the election.")).toBeVisible();

    await page.getByRole("button", { name: "Change my vote" }).click();
    await expect(ballotNames(page)).toHaveText(["Bob", "Dmitri"]);
    await page.getByRole("button", { name: "Move Dmitri up" }).click();
    await page.getByRole("button", { name: "Update Vote" }).click();
    await reviewDialog(page).getByRole("button", { name: "Update vote" }).click();

    await expect(page.getByText("Your ballot was submitted")).toBeVisible();
    expect(api.calls("POST", "elections/vote")[0].postDataJSON()).toEqual([{ candidateId: "d", rank: 1 }, { candidateId: "b", rank: 2 }]);
  });

  test("right after voting, Change my vote reopens the ballot just sent", async ({ page, api, signIn }) => {
    api.json("GET", "elections/ballot", { hasVoted: false, canChange: false, rankings: [] });
    api.json("GET", "elections/e1", makeElection());
    await signIn();
    await page.goto("/vote?electionId=e1");
    await available(page).filter({ hasText: "Alice" }).click();
    await page.getByRole("button", { name: "Cast Vote" }).click();
    await reviewDialog(page).getByRole("button", { name: "Submit ballot" }).click();
    await expect(page.getByText("Your ballot was submitted")).toBeVisible();

    api.json("GET", "elections/ballot", { hasVoted: true, canChange: true, rankings: [{ candidateId: "a", rank: 1 }] });
    await page.getByRole("button", { name: "Change my vote" }).click();
    await expect(ballotNames(page)).toHaveText(["Alice"]);
    await expect(page.getByRole("button", { name: "Update Vote" })).toBeEnabled();
    expect(api.calls("POST", "elections/vote")).toHaveLength(1);
  });
});

test.describe("Guest voting links", () => {
  test.beforeEach(async ({ api }) => {
    api.json("GET", "elections/e1", makeElection());
    api.json("GET", "elections/guest-ballot", { hasVoted: false, canChange: true, rankings: [], guestLabel: "Ada" });
  });

  test("a guest votes without an account through their link", async ({ page, api }) => {
    api.on("POST", "elections/guest-vote", (route) => route.fulfill({ status: 200, body: "" }));
    await page.goto("/vote?electionId=e1&code=abc123");
    await expect(page.getByText("Voting as Ada")).toBeVisible();
    await expect(page.getByText("You must be signed in to cast a ballot.")).toBeHidden();

    await available(page).filter({ hasText: "Bob" }).click();
    await page.getByRole("button", { name: "Cast Vote" }).click();
    await reviewDialog(page).getByRole("button", { name: "Submit ballot" }).click();
    await expect(page.getByText("Your ballot was submitted")).toBeVisible();

    const request = api.calls("POST", "elections/guest-vote")[0];
    const url = new URL(request.url());
    expect(url.searchParams.get("electionId")).toBe("e1");
    expect(url.searchParams.get("code")).toBe("abc123");
    expect(request.postDataJSON()).toEqual([{ candidateId: "b", rank: 1 }]);
    expect(request.headers()["authorization"]).toBeUndefined();
    expect(api.calls("POST", "elections/vote")).toHaveLength(0);
  });

  test("a guest who already voted can change their vote with the same link", async ({ page, api }) => {
    api.json("GET", "elections/guest-ballot", { hasVoted: true, canChange: true, rankings: [{ candidateId: "c", rank: 1 }], guestLabel: "Ada" });
    await page.goto("/vote?electionId=e1&code=abc123");
    await page.getByRole("button", { name: "Change my vote" }).click();
    await expect(ballotNames(page)).toHaveText(["Carmen"]);
  });

  test("a link with an unknown code says it isn't valid", async ({ page, api }) => {
    api.json("GET", "elections/guest-ballot", { error: "guest_voter_not_found", message: "This voting link isn't valid for this election." }, 404);
    await page.goto("/vote?electionId=e1&code=wrong");
    await expect(page.getByText("This voting link isn't valid")).toBeVisible();
    await expect(page.getByText("Available Candidates")).toHaveCount(0);
  });
});

test.describe("Managing guest links", () => {
  const ADMIN_ELECTION = { administrators: [CURRENT_USER.id] };
  const guest = (id: string, label: string, hasVoted = false) => ({ id, electionId: "e1", code: `code-${id}`, label, hasVoted });

  test("the organizer makes links, sees who voted, copies them and removes unused ones", async ({ page, api, signIn, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    api.json("GET", "elections/results", openResults(ADMIN_ELECTION));
    let guests = [guest("g1", "Grace", true)];
    api.on("GET", "elections/guest-voters", (route) => route.fulfill({ json: guests }));
    api.on("POST", "elections/guest-voters", (route) => {
      guests = [...guests, guest("g2", "Ada"), guest("g3", "Guest 3")];
      return route.fulfill({ status: 201, json: guests.slice(1) });
    });
    api.on("DELETE", "elections/guest-voters/g3", (route) => {
      guests = guests.filter(g => g.id !== "g3");
      return route.fulfill({ status: 204, body: "" });
    });
    await signIn();
    await page.goto("/view-results?electionId=e1");

    const card = page.locator("div", { has: page.getByRole("heading", { name: "Guest links" }) }).last();
    await expect(card.getByText("1 of 1 guests have voted")).toBeVisible();
    await card.getByLabel("Guest names, one per line").fill("Ada\n\n");
    await card.getByLabel("Unnamed links").fill("1");
    await card.getByRole("button", { name: "Make links" }).click();
    expect(api.calls("POST", "elections/guest-voters")[0].postDataJSON()).toEqual({ labels: ["Ada"], count: 1 });

    const rows = card.getByRole("list", { name: "Guest links" }).locator("li");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText("Voted");
    await expect(rows.nth(1)).toContainText("Not voted");
    await expect(card.getByLabel("Guest names, one per line")).toHaveValue("");

    // A used link can't be removed.
    await expect(card.getByRole("button", { name: "Remove link for Grace" })).toBeDisabled();

    await card.getByRole("button", { name: "Copy link for Ada" }).click();
    const origin = new URL(page.url()).origin;
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${origin}/vote?electionId=e1&code=code-g2`);
    await card.getByRole("button", { name: "Copy all links" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      [`Grace: ${origin}/vote?electionId=e1&code=code-g1`, `Ada: ${origin}/vote?electionId=e1&code=code-g2`, `Guest 3: ${origin}/vote?electionId=e1&code=code-g3`].join("\n"),
    );

    await card.getByRole("button", { name: "Remove link for Guest 3" }).click();
    await expect(rows).toHaveCount(2);
  });

  test("people who aren't the organizer don't see guest links", async ({ page, api, signIn }) => {
    api.json("GET", "elections/results", openResults());
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByRole("button", { name: "Vote" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Guest links" })).toHaveCount(0);
    expect(api.calls("GET", "elections/guest-voters")).toHaveLength(0);
  });

  test("guests are marked in the list of voters", async ({ page, api }) => {
    const results = openResults();
    results.voters = [{ id: "u1", name: "Pat" }, { id: "g1", name: "Grace", isGuest: true }];
    api.json("GET", "elections/results", results);
    await page.goto("/view-results?electionId=e1");
    await page.getByText("Voters (2)").click();
    await expect(page.getByText("Grace (guest)")).toBeVisible();
  });
});
