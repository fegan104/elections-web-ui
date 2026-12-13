import { test, expect, closedResults, openResults, CURRENT_USER } from "./support/fixtures";

const ADMIN = { administrators: [CURRENT_USER.id] };
const guest = (id: string, label: string, hasVoted = false) => ({ id, electionId: "e1", code: `code-${id}`, label, hasVoted });

test.describe("Results page layout", () => {
  test("an administrator's open election has one Voters card with Link, Invites and Voted tabs", async ({ page, api, signIn }) => {
    const results = openResults({ ...ADMIN, voters: ["u1", "g1"] });
    results.voters = [{ id: "u1", name: "Pat" }, { id: "g1", name: "Grace", isGuest: true }];
    api.json("GET", "elections/results", results);
    api.json("GET", "elections/guest-voters", [guest("g1", "Grace", true), guest("g2", "Ada")]);
    await signIn();
    await page.goto("/view-results?electionId=e1");

    await expect(page.getByRole("heading", { name: "Voters" })).toBeVisible();
    await expect(page.getByTestId("turnout-count")).toHaveText("2");
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveText(["Link", "Invites2", "Voted2"]);
    await expect(page.getByRole("tab", { name: "Link" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByLabel("Voting link", { exact: true })).toBeVisible();

    // Arrow keys move between tabs, as Material and WAI-ARIA tabs do.
    await page.getByRole("tab", { name: "Link" }).focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Invites" })).toBeFocused();
    await expect(page.getByRole("tabpanel").getByRole("list", { name: "Invites" }).locator("li")).toHaveCount(2);
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tabpanel").getByRole("list", { name: "Who voted" })).toHaveText(/Pat.*Grace \(guest\)/);
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("tab", { name: "Link" })).toHaveAttribute("aria-selected", "true");

    // The voter list lives in the tab, so it isn't repeated at the bottom of the page.
    await expect(page.locator("summary", { hasText: "Voters (" })).toHaveCount(0);
    // Close sits with the other admin actions, at the top.
    await expect(page.getByRole("group", { name: "Administrator actions" }).getByRole("button", { name: "Close election" })).toBeVisible();
  });

  test("an invite-only election that hides voters shows only invites, never a voter list, and counts from voterCount", async ({ page, api, signIn }) => {
    const results = { ...openResults({ ...ADMIN, voters: ["g1"], isPrivate: true, showVoters: false }), voters: [], voterCount: 1 };
    api.json("GET", "elections/results", results);
    api.json("GET", "elections/guest-voters", [guest("g1", "Grace", true)]);
    await signIn();
    await page.goto("/view-results?electionId=e1");

    await expect(page.getByText("1 seat · 4 candidates · 1 ballot cast")).toBeVisible();
    await expect(page.getByTestId("turnout-count")).toHaveText("1");
    await expect(page.getByText("Voters' names are hidden for this election.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Invites" })).toBeVisible();
    await expect(page.getByRole("tab")).toHaveCount(0);
    await expect(page.getByLabel("Voting link", { exact: true })).toHaveCount(0);
    await expect(page.getByText("1 of 1 invited person has voted")).toBeVisible();
    await expect(page.locator("summary", { hasText: "Voters (" })).toHaveCount(0);
  });

  test("an invite-only election that shows voters has Invites and Voted tabs", async ({ page, api, signIn }) => {
    const results = openResults({ ...ADMIN, voters: ["g1"], isPrivate: true, showVoters: true });
    results.voters = [{ id: "g1", name: "Grace", isGuest: true }];
    api.json("GET", "elections/results", results);
    api.json("GET", "elections/guest-voters", [guest("g1", "Grace", true)]);
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByRole("tab")).toHaveText(["Invites1", "Voted1"]);
    await page.getByRole("tab", { name: "Voted" }).click();
    await expect(page.getByRole("tabpanel").getByText("Grace (guest)")).toBeVisible();
  });

  test("a public election that hides voters has Link and Invites tabs, no Voted tab", async ({ page, api, signIn }) => {
    api.json("GET", "elections/results", { ...openResults({ ...ADMIN, showVoters: false }), voters: [], voterCount: 1 });
    api.json("GET", "elections/guest-voters", []);
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByRole("tab")).toHaveText(["Link", "Invites"]);
    await expect(page.getByTestId("turnout-count")).toHaveText("1");
  });

  test("closed results of an election that hides voters don't list them, public or private", async ({ page, api }) => {
    for (const isPrivate of [false, true]) {
      api.json("GET", "elections/results", { ...closedResults({ isPrivate, showVoters: false }), voters: [], voterCount: 2 });
      await page.goto("/view-results?electionId=e1");
      await expect(page.getByText("2 seats · 4 candidates · 2 ballots cast")).toBeVisible();
      await expect(page.getByRole("list", { name: "Winners" })).toBeVisible();
      await expect(page.locator("summary", { hasText: "Candidates (4)" })).toBeVisible();
      await expect(page.locator("summary", { hasText: "Voters (" })).toHaveCount(0);
      await expect(page.getByText("Voters' names are hidden for this election.")).toBeVisible();
    }
  });

  test("closed results of a private election that shows voters list them", async ({ page, api }) => {
    const results = closedResults({ isPrivate: true, showVoters: true });
    results.voters = [{ id: "g1", name: "Grace", isGuest: true }, { id: "g2", name: "Ada", isGuest: true }];
    api.json("GET", "elections/results", results);
    await page.goto("/view-results?electionId=e1");
    await page.locator("summary", { hasText: "Voters (2)" }).click();
    await expect(page.getByText("Grace (guest)")).toBeVisible();
  });

  test("a closed public election still lists its voters", async ({ page, api }) => {
    api.json("GET", "elections/results", closedResults());
    await page.goto("/view-results?electionId=e1");
    await page.locator("summary", { hasText: "Voters (2)" }).click();
    await expect(page.getByText("Pat")).toBeVisible();
  });

  test("on a phone the step-by-step controls and the Voters tabs fit without scrolling sideways", async ({ page, api, signIn }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    api.json("GET", "elections/results", openResults({ ...ADMIN }));
    api.json("GET", "elections/guest-voters", [guest("g1", "Grace", true), guest("g2", "Ada")]);
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByRole("tab", { name: "Voted" })).toBeVisible();
    for (const tab of await page.getByRole("tab").all()) {
      const inner = tab.locator("span").first();
      expect(await inner.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    }

    api.json("GET", "elections/results", closedResults());
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByRole("heading", { name: "Round 1 of 4" })).toBeVisible();
    const next = (await page.getByRole("button", { name: "Next" }).boundingBox())!;
    expect(next.x + next.width).toBeLessThanOrEqual(360);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  });
});
