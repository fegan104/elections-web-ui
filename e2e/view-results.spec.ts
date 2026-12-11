import { test, expect, closedResults, openResults, ALICE, BOB, CURRENT_USER } from "./support/fixtures";
import type { Locator, Page } from "@playwright/test";

const chart = (page: Page) => page.locator("figure");
const row = (page: Page, name: string) => page.locator(`figure li[aria-label^="${name}"]`);
const caption = (page: Page) => page.locator("figcaption");
const next = (page: Page) => page.getByRole("button", { name: "Next" });
const previous = (page: Page) => page.getByRole("button", { name: "Previous" });

/** Bar length as a fraction of the track. The chart's scale is the largest count in any round (40 here). */
async function barFraction(row: Locator) {
  return row.evaluate((li) => {
    const track = li.querySelector("div.relative")!;
    return track.firstElementChild!.getBoundingClientRect().width / track.getBoundingClientRect().width;
  });
}

test.describe("Results for a closed election", () => {
  test.beforeEach(async ({ api, page }) => {
    api.json("GET", "elections/results", closedResults());
    await page.goto("/view-results?electionId=e1&numWinners=2");
    await expect(chart(page)).toBeVisible();
  });

  test("winners come first, above the chart, with candidates and voters folded away", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "Board election" })).toBeVisible();
    await expect(page.getByText("Closed", { exact: true })).toBeVisible();
    await expect(page.getByText("2 seats · 4 candidates · 2 ballots cast")).toBeVisible();
    const winners = page.getByRole("list", { name: "Winners" }).locator("li");
    await expect(winners).toHaveText(["Alice40 votes", "Bob36 votes"]);
    await expect(page.getByText("Exhausted votes: 5").first()).toBeVisible();

    // Winners sit above the step-by-step chart.
    const winnersTop = (await page.getByRole("heading", { name: "Winners", exact: true }).boundingBox())!.y;
    const chartTop = (await chart(page).boundingBox())!.y;
    expect(winnersTop).toBeLessThan(chartTop);

    await expect(page.getByText("Anonymous (u2)")).toBeHidden();
    await page.getByText("Voters (2)").click();
    await expect(page.getByText("Anonymous (u2)")).toBeVisible();
    await expect(page.getByRole("button", { name: "Close election" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Vote" })).toHaveCount(0);
  });

  test("round 1: bars are proportional, ordered by first-round votes, quota marked", async ({ page }) => {
    await expect(caption(page)).toHaveText("Votes by candidate, round 1");
    await expect(page.locator("figure li[tabindex='0'] span[title]")).toHaveText(["Alice", "Bob", "Carmen", "Dmitri"]);
    for (const [name, votes] of [["Alice", 40], ["Bob", 30], ["Carmen", 20], ["Dmitri", 10]] as const) {
      expect(await barFraction(row(page, name))).toBeCloseTo(votes / 40, 2);
    }
    const quota = await page.locator("figure .border-dashed").evaluate((el) => {
      const parent = el.parentElement!.getBoundingClientRect();
      return (el.getBoundingClientRect().left - parent.left) / parent.width;
    });
    expect(quota).toBeCloseTo(34 / 40, 2);
    await expect(row(page, "Alice")).toContainText("Elected");
    await expect(row(page, "Bob")).not.toContainText("Elected");
    await expect(previous(page)).toBeDisabled();
    await expect(page.locator("input[type=range]")).toHaveCount(0);
  });

  test("stepping through rounds updates bars, eliminations and winners", async ({ page }) => {
    await next(page).click();
    await expect(caption(page)).toHaveText("Votes by candidate, round 2");
    await expect.poll(() => barFraction(row(page, "Bob"))).toBeCloseTo(33 / 40, 2);

    await next(page).click();
    await expect(caption(page)).toHaveText("Votes by candidate, round 3");
    await expect(row(page, "Dmitri")).toContainText("Eliminated");
    await expect.poll(() => barFraction(row(page, "Dmitri"))).toBe(0);
    await expect(page.locator('figure li[aria-label^="Exhausted"]')).toContainText("3");
    await expect(page.getByText("Carmen — 27 votes")).toBeVisible();

    await next(page).click();
    await expect(caption(page)).toHaveText("Votes by candidate, round 4");
    await expect(page.getByText("Action: FinishCounting")).toBeVisible();
    await expect(row(page, "Bob")).toContainText("Elected");
    await expect(row(page, "Carmen")).not.toContainText("Elected");
    await expect(next(page)).toBeDisabled();

    await previous(page).click();
    await expect(caption(page)).toHaveText("Votes by candidate, round 3");
  });

  test("hovering or focusing a bar shows exact votes and share of quota", async ({ page }) => {
    await row(page, "Bob").hover();
    await expect(page.getByRole("tooltip")).toHaveText("Bob: 30 votes (88% of quota)");
    await page.mouse.move(0, 0);
    await expect(page.getByRole("tooltip")).toHaveCount(0);

    await row(page, "Alice").focus();
    await expect(page.getByRole("tooltip")).toHaveText("Alice: 40 votes (118% of quota), elected");
  });

  test("an election created before seats were stored can be re-run with another number of seats", async ({ page, api }) => {
    await page.getByText("Count for a different number of seats").click();
    const input = page.getByLabel("Number of seats");
    await input.fill("");
    await expect(page.getByRole("button", { name: "Re-run results" })).toBeDisabled();
    await input.fill("3");
    await page.getByRole("button", { name: "Re-run results" }).click();
    await expect(page).toHaveURL(/numWinners=3/);
    await expect.poll(() => api.calls("GET", "elections/results").some((r) => new URL(r.url()).searchParams.get("numWinners") === "3")).toBe(true);
  });
});

test.describe("Results for a closed election with stored seats", () => {
  test("shows the stored seats and offers no re-run", async ({ page, api }) => {
    api.json("GET", "elections/results", closedResults({ numWinners: 2 }));
    await page.goto("/view-results?electionId=e1");
    await expect(chart(page)).toBeVisible();
    await expect(page.getByText("2 seats · 4 candidates · 2 ballots cast")).toBeVisible();
    await expect(page.getByText("Count for a different number of seats")).toHaveCount(0);
  });
});

test.describe("Results for an open election", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  const adminResults = () => openResults({ administrators: [CURRENT_USER.id], numWinners: 1 });

  test.beforeEach(async ({ api }) => {
    api.json("GET", "elections/results", openResults());
  });

  test("a voter sees no chart, a Vote button, and no admin controls", async ({ page }) => {
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByText("Results will appear here once the organizer closes the election.")).toBeVisible();
    await expect(page.getByText("Open", { exact: true })).toBeVisible();
    await expect(chart(page)).toHaveCount(0);
    await expect(page.getByText("Step-by-Step")).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Vote" })).toHaveAttribute("href", "/vote?electionId=e1");
    await expect(page.getByRole("button", { name: "Close election" })).toHaveCount(0);
    await expect(page.getByLabel("Voting link", { exact: true })).toHaveCount(0);
  });

  test("a signed-in voter who isn't an administrator sees no admin controls either", async ({ page, signIn }) => {
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByText("Results will appear here once the organizer closes the election.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Close election" })).toHaveCount(0);
    await expect(page.getByLabel("Voting link", { exact: true })).toHaveCount(0);
  });

  test("an administrator can copy the voting link and sees its QR code", async ({ page, api, signIn }) => {
    api.json("GET", "elections/results", adminResults());
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByRole("heading", { name: "Invite voters" })).toBeVisible();
    await expect(page.getByLabel("Voting link", { exact: true })).toHaveValue("http://localhost:3100/vote?electionId=e1");
    await expect(page.getByRole("img", { name: "QR code for the voting link" })).toBeVisible();
    await page.getByRole("button", { name: "Copy link" }).click();
    await expect(page.getByRole("button", { name: "Copied!" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("http://localhost:3100/vote?electionId=e1");
  });

  test("a just-created election greets its administrator", async ({ page, api, signIn }) => {
    api.json("GET", "elections/results", adminResults());
    await signIn();
    await page.goto("/view-results?electionId=e1&created=1");
    await expect(page.getByRole("heading", { name: "Your election is ready" })).toBeVisible();
  });

  test("closing asks for confirmation, then calls the API with the user's token and shows the results", async ({ page, api, signIn }) => {
    api.json("GET", "elections/results", adminResults());
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await page.getByRole("button", { name: "Close election" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    expect(api.calls("POST", "elections/close")).toHaveLength(0);

    await page.getByRole("button", { name: "Close election" }).click();
    const close = page.getByRole("button", { name: "Close and count" });
    await expect(page.getByText("Close voting now?")).toBeVisible();
    // From here on the server reports the election as closed.
    api.json("POST", "elections/close", closedResults());
    api.json("GET", "elections/results", closedResults());
    await close.click();

    await expect(chart(page)).toBeVisible();
    const request = api.calls("POST", "elections/close")[0];
    expect(new URL(request.url()).searchParams.get("electionId")).toBe("e1");
    expect(request.headers()["authorization"]).toMatch(/^Bearer ey/);
  });
});

test.describe("Results edge cases", () => {
  test("an API error is shown", async ({ page, api }) => {
    api.status("GET", "elections/results", 500);
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByText("HTTP error! status: 500")).toBeVisible({ timeout: 15_000 });
  });

  test("a missing numWinners falls back to 1", async ({ page, api }) => {
    api.json("GET", "elections/results", closedResults());
    await page.goto("/view-results?electionId=e1");
    await expect(chart(page)).toBeVisible();
    expect(new URL(api.calls("GET", "elections/results")[0].url()).searchParams.get("numWinners")).toBe("1");
  });

  test("a one-round count disables both step buttons", async ({ page, api }) => {
    const results = closedResults();
    results.voteCountingResponse!.rounds = [{
      roundNumber: 1, quota: 5, action: "FinishCounting", exhausted: 0,
      winners: [{ candidate: ALICE, votes: 7 }], candidates: [{ candidate: BOB, votes: 2 }],
    }];
    api.json("GET", "elections/results", results);
    await page.goto("/view-results?electionId=e1");
    await expect(chart(page)).toBeVisible();
    await expect(previous(page)).toBeDisabled();
    await expect(next(page)).toBeDisabled();
  });

  test("a long candidate name is truncated on a phone without horizontal scrolling", async ({ page, api }) => {
    const results = closedResults();
    const longName = "Maximiliana Featherstonehaugh-Vanderbilt";
    results.voteCountingResponse!.rounds = results.voteCountingResponse!.rounds.map((r) => ({
      ...r, winners: r.winners.map((w) => (w.candidate.id === "a" ? { ...w, candidate: { ...w.candidate, name: longName } } : w)),
    }));
    api.json("GET", "elections/results", results);
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/view-results?electionId=e1");
    await expect(page.locator(`figure span[title="${longName}"]`)).toBeVisible();
    const fits = await page.locator("figure").evaluate((f) => f.scrollWidth <= f.clientWidth);
    expect(fits).toBe(true);
  });

  test("a link without an electionId tells the user the election can't be found", async ({ page, api }) => {
    await page.goto("/view-results");
    await expect(page.getByText("can't find results for that election")).toBeVisible();
    expect(api.calls("GET", "elections/results")).toHaveLength(0);
  });
});
