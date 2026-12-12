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

test.describe("Guest voting links", () => {
  test.beforeEach(async ({ api }) => {
    api.json("GET", "elections/e1", makeElection());
    api.json("GET", "elections/guest-voter", { label: "Ada", hasVoted: false });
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

  test("a guest link that was already used says so instead of showing a ballot", async ({ page, api }) => {
    api.json("GET", "elections/guest-voter", { label: "Ada", hasVoted: true });
    await page.goto("/vote?electionId=e1&code=abc123");
    await expect(page.getByText("You've already voted in this election")).toBeVisible();
    await expect(page.getByText("Available Candidates")).toHaveCount(0);
  });

  test("a link with an unknown code says it isn't valid", async ({ page, api }) => {
    api.json("GET", "elections/guest-voter", { error: "guest_voter_not_found", message: "This voting link isn't valid for this election." }, 404);
    await page.goto("/vote?electionId=e1&code=wrong");
    await expect(page.getByText("This voting link isn't valid")).toBeVisible();
    await expect(page.getByText("Available Candidates")).toHaveCount(0);
  });
});

test.describe("Managing guest links", () => {
  const ADMIN_ELECTION = { administrators: [CURRENT_USER.id] };
  const guest = (id: string, label: string, hasVoted = false) => ({ id, electionId: "e1", code: `code-${id}`, label, hasVoted });

  test("the organizer makes a link to share by hand, sees who voted, copies links and removes unused ones", async ({ page, api, signIn, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    api.json("GET", "elections/results", openResults(ADMIN_ELECTION));
    let guests = [guest("g1", "Grace", true)];
    api.on("GET", "elections/guest-voters", (route) => route.fulfill({ json: guests }));
    api.on("POST", "elections/guest-voters", (route, request) => {
      const body = request.postDataJSON();
      const added = body.labels.length > 0 ? [guest("g2", body.labels[0])] : [guest("g3", "Guest 3")];
      guests = [...guests, ...added];
      return route.fulfill({ status: 201, json: added });
    });
    api.on("DELETE", "elections/guest-voters/g3", (route) => {
      guests = guests.filter(g => g.id !== "g3");
      return route.fulfill({ status: 204, body: "" });
    });
    await signIn();
    await page.goto("/view-results?electionId=e1");

    const card = page.locator("div", { has: page.getByRole("heading", { name: "Guest links" }) }).last();
    await expect(card.getByText("1 of 1 guests have voted")).toBeVisible();
    const rows = card.getByRole("list", { name: "Guest links" }).locator("li");
    const origin = new URL(page.url()).origin;

    // The manual link is a secondary option in a dialog: it's made on Create and shown ready to copy.
    await card.getByRole("button", { name: "Create a link" }).click();
    const dialog = page.getByRole("dialog", { name: "Create a link" });
    await dialog.getByLabel("Name (optional)").fill("Ada");
    await dialog.getByLabel("Name (optional)").press("Enter");
    const done = page.getByRole("dialog", { name: "Link for Ada" });
    await expect(done.getByLabel("Voting link")).toHaveValue(`${origin}/vote?electionId=e1&code=code-g2`);
    await done.getByRole("button", { name: "Copy link" }).click();
    await expect(done.getByRole("button", { name: "Copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${origin}/vote?electionId=e1&code=code-g2`);
    await done.getByRole("button", { name: "Done" }).click();
    await expect(done).toBeHidden();
    await expect(rows).toHaveCount(2);

    // Without a name it's "Guest N", and the dialog starts fresh.
    await card.getByRole("button", { name: "Create a link" }).click();
    await expect(dialog.getByLabel("Name (optional)")).toHaveValue("");
    await dialog.getByRole("button", { name: "Create link" }).click();
    await expect(page.getByRole("dialog", { name: "Link for Guest 3" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(rows).toHaveCount(3);
    expect(api.calls("POST", "elections/guest-voters").map(r => r.postDataJSON())).toEqual([
      { labels: ["Ada"], invitees: [], count: 0 },
      { labels: [], invitees: [], count: 1 },
    ]);
    await expect(rows.nth(0)).toContainText("Voted");
    await expect(rows.nth(1)).toContainText("Not voted");

    // A used link can't be removed.
    await expect(card.getByRole("button", { name: "Remove link for Grace" })).toBeDisabled();

    await card.getByRole("button", { name: "Copy link for Ada" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${origin}/vote?electionId=e1&code=code-g2`);
    await card.getByRole("button", { name: "Copy all links" }).click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      [`Grace: ${origin}/vote?electionId=e1&code=code-g1`, `Ada: ${origin}/vote?electionId=e1&code=code-g2`, `Guest 3: ${origin}/vote?electionId=e1&code=code-g3`].join("\n"),
    );

    await card.getByRole("button", { name: "Remove link for Guest 3" }).click();
    await expect(rows).toHaveCount(2);
  });

  test("the organizer builds a list of people to invite, then sends every invite at once, and can resend", async ({ page, api, signIn }) => {
    api.json("GET", "elections/results", openResults(ADMIN_ELECTION));
    type Guest = ReturnType<typeof guest> & { email?: string; emailed?: boolean };
    let guests: Guest[] = [];
    let next = 1;
    api.on("GET", "elections/guest-voters", (route) => route.fulfill({ json: guests }));
    api.on("POST", "elections/guest-voters", (route, request) => {
      const body = request.postDataJSON() as { labels: string[], invitees: { email: string, name?: string }[], count: number };
      const added: Guest[] = body.invitees.map(i => {
        const id = `g${next++}`;
        // Addresses at "typo" bounce.
        return { ...guest(id, i.name ?? `Guest ${next - 1}`), email: i.email, emailed: !i.email.includes("typo") };
      });
      guests = [...guests, ...added];
      return route.fulfill({ status: 201, json: added });
    });
    api.on("POST", "elections/guest-voters/g3/email", (route) => {
      guests = guests.map(g => g.id === "g3" ? { ...g, emailed: true } : g);
      return route.fulfill({ json: guests.find(g => g.id === "g3") });
    });
    await signIn();
    await page.goto("/view-results?electionId=e1");

    const card = page.locator("div", { has: page.getByRole("heading", { name: "Guest links" }) }).last();
    const name = card.getByRole("textbox", { name: "Name (optional)" });
    const email = card.getByLabel("Email", { exact: true });
    const batch = card.getByRole("list", { name: "Invites to send" }).locator("li");
    const rows = card.getByRole("list", { name: "Guest links" }).locator("li");
    await expect(card.getByRole("button", { name: "Send invites" })).toBeDisabled();

    // A missing or bad address is caught.
    await card.getByRole("button", { name: "Add", exact: true }).click();
    await expect(card.getByText("Enter an email address", { exact: true })).toBeVisible();
    await name.fill("Ada Lovelace");
    await email.fill("ada@example");
    await email.press("Enter");
    await expect(card.getByText("Enter an email address like name@example.com")).toBeVisible();
    await expect(email).toHaveAttribute("aria-invalid", "true");

    // Adding only builds the list: nothing is sent yet.
    await email.fill("ada@example.com");
    await email.press("Enter");
    await expect(batch).toHaveCount(1);
    await expect(batch.nth(0)).toContainText("Ada Lovelace ada@example.com");
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("");
    await expect(email).toHaveValue("");

    // The same address twice is refused.
    await email.fill("ADA@example.com");
    await email.press("Enter");
    await expect(card.getByText("This address is already on the list")).toBeVisible();
    await email.fill("bob@example.com");
    await email.press("Enter");
    await expect(batch).toHaveCount(2);

    // Many at once from a pasted list, also into the batch.
    await card.getByRole("button", { name: "Paste a list" }).click();
    const dialog = page.getByRole("dialog", { name: "Paste a list" });
    await dialog.getByLabel("Email addresses").fill("grace@example.com\nAlan Turing\talan@typo.co\nada@example.com\nnot an address\n");
    await expect(dialog.getByText("1 line has no email address and will be skipped. 1 address is already on the list.")).toBeVisible();
    await dialog.getByRole("button", { name: "Add 2 people" }).click();
    await expect(dialog).toBeHidden();
    await expect(batch).toHaveCount(4);

    // People can be taken off before sending.
    await card.getByRole("button", { name: "Don't invite bob@example.com" }).click();
    await expect(batch).toHaveCount(3);
    expect(api.calls("POST", "elections/guest-voters")).toHaveLength(0);

    await card.getByRole("button", { name: "Send 3 invites" }).click();
    await expect(batch).toHaveCount(0);
    expect(api.calls("POST", "elections/guest-voters").map(r => r.postDataJSON())).toEqual([{
      labels: [],
      invitees: [{ email: "ada@example.com", name: "Ada Lovelace" }, { email: "grace@example.com" }, { email: "alan@typo.co", name: "Alan Turing" }],
      count: 0,
    }]);
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText("Emailed");
    await expect(rows.nth(2)).toContainText("Not sent");
    await expect(card.getByRole("alert")).toHaveText("1 email couldn't be sent. Check the address, then use Send email to try again.");

    await card.getByRole("button", { name: "Send email to Alan Turing" }).click();
    await expect(rows.nth(2)).toContainText("Emailed");
    expect(api.calls("POST", "elections/guest-voters/g3/email")).toHaveLength(1);
  });

  test("invites the server can't send show its reason and stay on the list to try again", async ({ page, api, signIn }) => {
    api.json("GET", "elections/results", openResults(ADMIN_ELECTION));
    api.json("GET", "elections/guest-voters", []);
    api.json("POST", "elections/guest-voters", { error: "email_not_configured", message: "Sending email isn't set up on this server yet." }, 503);
    await signIn();
    await page.goto("/view-results?electionId=e1");
    const card = page.locator("div", { has: page.getByRole("heading", { name: "Guest links" }) }).last();
    await card.getByLabel("Email", { exact: true }).fill("ada@example.com");
    await card.getByRole("button", { name: "Add", exact: true }).click();
    await card.getByRole("button", { name: "Send 1 invite" }).click();
    await expect(card.getByRole("alert")).toHaveText("Sending email isn't set up on this server yet.");
    await expect(card.getByRole("list", { name: "Invites to send" }).locator("li")).toHaveCount(1);
    await expect(card.getByRole("button", { name: "Send 1 invite" })).toBeEnabled();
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
