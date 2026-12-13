import { test, expect, makeElection, openResults, closedResults, ALICE, BOB, CARMEN, DMITRI, CURRENT_USER } from "./support/fixtures";
import type { Page } from "@playwright/test";

// Closing times are shown and entered in the viewer's time zone; pin it so the text is predictable.
test.use({ timezoneId: "America/New_York", locale: "en-US" });

const HOUR = 60 * 60 * 1000;
const candidateNameInputs = (page: Page) => page.getByRole("list", { name: "Candidates" }).getByLabel(/^Candidate \d+ name$/);
const candidateNames = (page: Page) => candidateNameInputs(page).evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
const closeSwitch = (page: Page) => page.getByRole("switch", { name: "Close automatically" });
const closingTime = (page: Page) => page.getByLabel("Closing time");
const save = (page: Page, name = "Save") => page.getByRole("button", { name, exact: true });
const chart = (page: Page) => page.locator("figure");

/** A `datetime-local` value for a time, in the pinned New York zone. */
const localValue = (page: Page, ms: number) => page.evaluate((ms) => {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}, ms);

/** A whole minute a couple of days from now, so it survives the round trip through a datetime-local input. */
const futureMinute = () => Math.floor((Date.now() + 2 * 24 * HOUR) / 60_000) * 60_000;

const formatted = (ms: number) =>
  new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York" }).format(ms);

const mine = (overrides = {}) => openResults({ administrators: [CURRENT_USER.id], ...overrides });

test.describe("Creating with descriptions and a closing time", () => {
  test("candidates get optional descriptions and the election can close itself", async ({ page, api, signIn }) => {
    api.json("POST", "elections/create", makeElection({ id: "new-1", administrators: [CURRENT_USER.id] }));
    api.json("GET", "elections/results", mine({ id: "new-1" }));
    await signIn();
    await page.goto("/create-election");
    await page.getByPlaceholder("Election Name").fill("Board election");
    for (const name of ["Alice", "Bob"]) {
      await page.getByPlaceholder("Candidate name").fill(name);
      await page.getByPlaceholder("Candidate name").press("Enter");
    }
    await page.getByLabel("Description for Alice").fill("  Treasurer since 2024 ");

    // Off by default; turning it on suggests this time tomorrow, on the hour.
    await expect(closeSwitch(page)).toHaveAttribute("aria-checked", "false");
    await expect(page.getByText("Off: you close the election yourself")).toBeVisible();
    await closeSwitch(page).click();
    await expect(closeSwitch(page)).toHaveAttribute("aria-checked", "true");
    await expect(closingTime(page)).toHaveValue(/T\d\d:00$/);

    // A time in the past is an error.
    await closingTime(page).fill(await localValue(page, Date.now() - HOUR));
    await expect(page.getByText("Pick a time in the future.")).toBeVisible();
    await expect(save(page)).toBeDisabled();

    const closesAt = futureMinute();
    await closingTime(page).fill(await localValue(page, closesAt));
    await expect(page.getByText("Voting stops at this time and the results are counted.")).toBeVisible();
    await save(page).click();

    await expect.poll(() => api.calls("POST", "elections/create").length).toBe(1);
    expect(api.calls("POST", "elections/create")[0].postDataJSON()).toEqual({
      name: "Board election",
      candidates: [{ name: "Alice", description: "Treasurer since 2024" }, { name: "Bob", description: null }],
      numWinners: 1,
      closesAt,
      isPrivate: false,
    });
  });

  test("candidate names can be fixed in place, but not left blank or repeated", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await page.getByPlaceholder("Election Name").fill("Board election");
    for (const name of ["Alice", "Bbo"]) {
      await page.getByPlaceholder("Candidate name").fill(name);
      await page.getByPlaceholder("Candidate name").press("Enter");
    }
    const second = page.getByLabel("Candidate 2 name");
    await second.fill("");
    await expect(page.getByText("Every candidate needs a name.")).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await second.fill("Alice");
    await expect(page.getByText("Each candidate needs a different name.")).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await second.fill("Bob");
    await expect(save(page)).toBeEnabled();
    await expect.poll(() => candidateNames(page)).toEqual(["Alice", "Bob"]);
  });
});

test.describe("Duplicating an election", () => {
  test("Duplicate starts a new election from a copy, without the old closing time", async ({ page, api, signIn }) => {
    const source = makeElection({
      administrators: [CURRENT_USER.id], isOpen: false, numWinners: 2, closesAt: Date.now() - HOUR,
      candidates: [{ ...ALICE, description: "Treasurer" }, BOB, CARMEN, DMITRI],
    });
    api.json("GET", "elections/results", closedResults({ ...source }));
    api.json("GET", "elections/e1", source);
    api.json("POST", "elections/create", makeElection({ id: "new-2", administrators: [CURRENT_USER.id] }));
    api.json("GET", "elections/results", mine({ id: "new-2" }));
    await signIn();
    // The results mock above is replaced by the new election's, so open the closed one first.
    api.json("GET", "elections/results", closedResults({ ...source }));
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);
    await page.getByRole("link", { name: "Duplicate" }).click();

    await expect(page).toHaveURL(/\/create-election\?from=e1$/);
    await expect(page.getByPlaceholder("Election Name")).toHaveValue("Board election (copy)");
    await expect.poll(() => candidateNames(page)).toEqual(["Alice", "Bob", "Carmen", "Dmitri"]);
    await expect(page.getByLabel("Description for Alice")).toHaveValue("Treasurer");
    await expect(page.getByLabel("Seats to fill")).toHaveValue("2");
    await expect(closeSwitch(page)).toHaveAttribute("aria-checked", "false");

    api.json("GET", "elections/results", mine({ id: "new-2" }));
    await save(page).click();
    await expect.poll(() => api.calls("POST", "elections/create").length).toBe(1);
    const body = api.calls("POST", "elections/create")[0].postDataJSON();
    expect(body.name).toBe("Board election (copy)");
    // A copy is a new election: none of the old candidate ids go along.
    expect(body.candidates).toEqual([
      { name: "Alice", description: "Treasurer" },
      { name: "Bob", description: null },
      { name: "Carmen", description: null },
      { name: "Dmitri", description: null },
    ]);
    expect(body.closesAt).toBeNull();
    await expect(page).toHaveURL(/\/view-results\?electionId=new-2&created=1$/);
  });

  test("voters don't see Edit or Duplicate", async ({ page, api, signIn }) => {
    api.json("GET", "elections/results", openResults());
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByRole("heading", { name: "Board election" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Administrator actions" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Voters" })).toHaveCount(0);
    await expect(page.getByTestId("turnout-count")).toHaveCount(0);
  });
});

test.describe("Editing an election", () => {
  test("before anyone votes, an administrator can fix everything", async ({ page, api, signIn }) => {
    const election = makeElection({ administrators: [CURRENT_USER.id], voters: [], name: "Bord election" });
    api.json("GET", "elections/results", mine({ voters: [], name: "Bord election" }));
    api.json("GET", "elections/e1", election);
    api.json("POST", "elections/edit", { ...election, name: "Board election" });
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await page.getByRole("link", { name: "Edit" }).click();

    await expect(page).toHaveURL(/\/edit-election\?electionId=e1$/);
    await expect(page.getByPlaceholder("Election Name")).toHaveValue("Bord election");
    await page.getByPlaceholder("Election Name").fill("Board election");
    await page.getByLabel("Candidate 2 name").fill("Robert");
    await page.getByLabel("Description for Carmen").fill("See https://example.com/carmen");
    await page.getByRole("button", { name: "Remove Dmitri" }).click();
    await page.getByPlaceholder("Candidate name").fill("Eve");
    await page.getByPlaceholder("Candidate name").press("Enter");
    await page.getByLabel("Seats to fill").fill("2");
    await save(page, "Save changes").click();

    await expect.poll(() => api.calls("POST", "elections/edit").length).toBe(1);
    const request = api.calls("POST", "elections/edit")[0];
    expect(new URL(request.url()).searchParams.get("electionId")).toBe("e1");
    expect(request.headers()["authorization"]).toMatch(/^Bearer ey/);
    expect(request.postDataJSON()).toEqual({
      name: "Board election",
      candidates: [
        { id: "a", name: "Alice", description: null },
        { id: "b", name: "Robert", description: null },
        { id: "c", name: "Carmen", description: "See https://example.com/carmen" },
        { name: "Eve", description: null },
      ],
      numWinners: 2,
      closesAt: null,
      isPrivate: false,
    });
    await expect(page).toHaveURL(/\/view-results\?electionId=e1$/);
  });

  test("after the first vote only the closing time can change", async ({ page, api, signIn }) => {
    const election = makeElection({ administrators: [CURRENT_USER.id], voters: ["u1"] });
    api.json("GET", "elections/results", mine());
    api.json("GET", "elections/e1", election);
    api.json("POST", "elections/edit", election);
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await page.getByRole("link", { name: "Change closing time" }).click();

    await expect(page.getByText("People have already voted, so only the closing time can change.")).toBeVisible();
    await expect(page.getByPlaceholder("Election Name")).toBeDisabled();
    await expect(page.getByLabel("Candidate 1 name")).toBeDisabled();
    await expect(page.getByLabel("Seats to fill")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Remove Alice" })).toBeDisabled();
    // The one thing that can change comes first, above the locked fields.
    const switchTop = (await closeSwitch(page).boundingBox())!.y;
    expect(switchTop).toBeLessThan((await page.getByPlaceholder("Election Name").boundingBox())!.y);

    await closeSwitch(page).click();
    const closesAt = futureMinute();
    await closingTime(page).fill(await localValue(page, closesAt));
    await save(page, "Save changes").click();
    await expect.poll(() => api.calls("POST", "elections/edit").length).toBe(1);
    expect(api.calls("POST", "elections/edit")[0].postDataJSON()).toMatchObject({ name: "Board election", numWinners: 1, closesAt });
  });

  test("a refusal from the API is shown on the form", async ({ page, api, signIn }) => {
    api.json("GET", "elections/e1", makeElection({ administrators: [CURRENT_USER.id] }));
    api.json("POST", "elections/edit", { error: "election_has_votes", message: "People have already voted, so the name, candidates and seats can't change." }, 409);
    await signIn();
    await page.goto("/edit-election?electionId=e1");
    await page.getByPlaceholder("Election Name").fill("Renamed");
    await save(page, "Save changes").click();
    await expect(page.getByText("People have already voted, so the name, candidates and seats can't change.")).toBeVisible();
    await expect(page).toHaveURL(/\/edit-election/);
  });

  test("people who aren't administrators, and closed elections, get a message instead of the form", async ({ page, api, signIn }) => {
    api.json("GET", "elections/e1", makeElection());
    await page.goto("/edit-election?electionId=e1");
    await expect(page.getByText("Only the election's administrators can edit it.")).toBeVisible();
    await expect(page.getByPlaceholder("Election Name")).toHaveCount(0);

    api.json("GET", "elections/e1", makeElection({ administrators: [CURRENT_USER.id], isOpen: false }));
    await signIn();
    await page.goto("/edit-election?electionId=e1");
    await expect(page.getByText("This election is closed, so it can't be edited.")).toBeVisible();
    await expect(page.getByRole("link", { name: "View election" })).toHaveAttribute("href", "/view-results?electionId=e1");
  });
});

test.describe("Turnout and scheduled close", () => {
  test("administrators see turnout while the election is open, and it keeps itself current", async ({ page, api, signIn }) => {
    await page.clock.install();
    api.json("GET", "elections/results", mine({ voters: ["u1"] }));
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByRole("heading", { name: "Voters" })).toBeVisible();
    await expect(page.getByTestId("turnout-count")).toHaveText("1");
    await expect(page.getByText("voted so far")).toBeVisible();
    await expect(page.getByText("Results stay hidden until the election closes.")).toBeVisible();

    api.json("GET", "elections/results", { ...mine({ voters: ["u1", "u2", "u3"] }), voters: [{ id: "u1", name: "Pat" }, { id: "u2", name: "Sam" }, { id: "u3", name: "" }] });
    await page.clock.fastForward(16_000);
    await expect(page.getByTestId("turnout-count")).toHaveText("3");
    await expect(page.getByRole("tab", { name: "Voted" })).toContainText("3");
  });

  test("a scheduled election shows when it closes, then shows the results once it has", async ({ page, api }) => {
    await page.clock.install();
    const closesAt = Date.now() + 10 * 60_000;
    api.json("GET", "elections/results", openResults({ closesAt }));
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByText(`Closes ${formatted(closesAt)}`)).toBeVisible();
    await expect(page.getByText(`Results will appear here when voting closes on ${formatted(closesAt)}.`)).toBeVisible();

    // The server closes it at that time; the page notices without a reload.
    api.json("GET", "elections/results", closedResults({ closesAt }));
    await page.clock.fastForward(10 * 60_000 + 2_000);
    await expect(chart(page)).toBeVisible();
    await expect(page.getByText(/^Closes /)).toHaveCount(0);
  });

  test("an administrator is told the election closes itself and can still close early", async ({ page, api, signIn }) => {
    const closesAt = Date.now() + 2 * 24 * HOUR;
    api.json("GET", "elections/results", mine({ closesAt }));
    await signIn();
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByText(`Voting is open until ${formatted(closesAt)}, when the ballots are counted automatically.`)).toBeVisible();
    await expect(page.getByRole("button", { name: "Close election" })).toBeVisible();
  });

  test("the elections list shows when open elections close", async ({ page, api, signIn }) => {
    const closesAt = Date.now() + 2 * 24 * HOUR;
    api.json("GET", "elections", [makeElection({ administrators: [CURRENT_USER.id], closesAt })]);
    await signIn();
    await page.goto("/");
    await expect(page.getByText(`Closes ${formatted(closesAt)}`)).toBeVisible();
  });
});

test.describe("Candidate descriptions", () => {
  test("voters see descriptions on the ballot, with links that open in a new tab", async ({ page, api }) => {
    api.json("GET", "elections/e1", makeElection({ candidates: [{ ...ALICE, description: "Bio: https://example.com/alice" }, BOB] }));
    await page.goto("/vote?electionId=e1");
    const link = page.getByRole("link", { name: "https://example.com/alice" });
    await expect(page.getByText("Bio:")).toBeVisible();
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    // The link sits beside the candidate's button, not inside it.
    expect(await link.evaluate((a) => a.closest("button"))).toBeNull();
  });

  test("the results page lists descriptions with the candidates", async ({ page, api }) => {
    api.json("GET", "elections/results", closedResults({ candidates: [{ ...ALICE, description: "Treasurer" }, BOB, CARMEN, DMITRI] }));
    await page.goto("/view-results?electionId=e1");
    await page.getByText("Candidates (4)").click();
    await expect(page.getByText("Treasurer")).toBeVisible();
  });
});
