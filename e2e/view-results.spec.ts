import { test, expect, closedResults, openResults, ALICE, BOB } from "./support/fixtures";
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

  test("summary lists status, voters (anonymous by id) and winners", async ({ page }) => {
    await expect(page.getByText("Results for Board election")).toBeVisible();
    await expect(page.getByText("Status:").locator("..")).toContainText("Closed");
    await expect(page.getByText("Voters: 2 total vote(s)")).toBeVisible();
    await expect(page.getByText("Anonymous (u2)")).toBeVisible();
    await expect(page.getByText("Alice — 40 votes").first()).toBeVisible();
    await expect(page.getByText("Exhausted votes: 5").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Close election" })).toBeHidden();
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

  test("re-running with another number of winners updates the URL and refetches", async ({ page, api }) => {
    const input = page.locator("input[type=number]");
    await input.fill("");
    await expect(page.getByRole("button", { name: "Re-run results" })).toBeDisabled();
    await input.fill("3");
    await page.getByRole("button", { name: "Re-run results" }).click();
    await expect(page).toHaveURL(/numWinners=3/);
    await expect.poll(() => api.calls("GET", "elections/results").some((r) => new URL(r.url()).searchParams.get("numWinners") === "3")).toBe(true);
  });
});

test.describe("Results for an open election", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });

  test.beforeEach(async ({ api }) => {
    api.json("GET", "elections/results", openResults());
  });

  test("shows no chart and offers to share or close", async ({ page }) => {
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByText("This eleciton is still open for voting.")).toBeVisible();
    await expect(chart(page)).toHaveCount(0);
    await expect(page.getByText("Step-by-Step")).toHaveCount(0);
  });

  test("share dialog copies the voting link", async ({ page }) => {
    await page.goto("/view-results?electionId=e1");
    await page.getByRole("button", { name: "Share voting link" }).click();
    const dialog = page.locator("dialog[open]");
    await expect(dialog).toContainText("http://localhost:3100/vote?electionId=e1");
    await dialog.getByRole("button", { name: "Copy" }).click();
    await expect(dialog.getByRole("button", { name: "Copied!" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("http://localhost:3100/vote?electionId=e1");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("dialog[open]")).toHaveCount(0);
  });

  test("closing the election calls the API with the user's token and shows the results", async ({ page, api, signIn }) => {
    await signIn();
    await page.goto("/view-results?electionId=e1");
    const close = page.getByRole("button", { name: "Close election" });
    await expect(close).toBeVisible();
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

  // KNOWN BUG: with no electionId the results query is never enabled, so the page shows a
  // spinner forever instead of its "can't find results" message. Marked test.fail() so it goes
  // red once this is fixed.
  test("a link without an electionId tells the user the election can't be found", async ({ page, api }) => {
    test.fail(true, "Known bug: /view-results without electionId spins forever");
    void api;
    await page.goto("/view-results");
    await expect(page.getByText("can't find results for that election")).toBeVisible();
  });
});
