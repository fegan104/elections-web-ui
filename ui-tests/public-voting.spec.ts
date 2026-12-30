import { test, expect, makeElection, openResults, closedResults, CURRENT_USER, TEST_USER, electionNameInput, addCandidates, signInViaForm } from "./support/fixtures";
import type { Page } from "@playwright/test";

const available = (page: Page) => page.locator("h4", { hasText: "Available Candidates" }).locator("..").locator("li button");
const castVote = (page: Page) => page.getByRole("button", { name: "Cast Vote" });
const anyoneRadio = (page: Page) => page.getByRole("radio", { name: "Anyone with the link" });
async function submitBallot(page: Page) {
  await available(page).filter({ hasText: "Bob" }).click();
  await castVote(page).click();
  await page.getByRole("dialog", { name: "Review your ballot" }).getByRole("button", { name: "Submit ballot" }).click();
}

const PUBLIC = { allowsAnonymous: true };
const ADMIN = { administrators: [CURRENT_USER.id] };
/** The anonymous voter's id in the elections API. */
const ANONYMOUS_VOTER = { id: "anon-voter", name: "" };

test.describe("Creating a public election", () => {
  test("Anyone with the link is the default and sends allowsAnonymous", async ({ page, api, signIn }) => {
    api.json("POST", "elections/create", makeElection({ id: "new-1", ...ADMIN, ...PUBLIC }));
    api.json("GET", "elections/results", openResults({ id: "new-1", ...ADMIN, ...PUBLIC }));
    api.json("GET", "elections/guest-voters", []);
    await signIn();
    await page.goto("/create-election");
    await electionNameInput(page).fill("Lunch");
    await addCandidates(page, ["Tacos", "Pizza"]);
    await expect(anyoneRadio(page)).toBeChecked();
    await expect(page.getByText("Anyone on the internet with the link can cast a ballot")).toBeVisible();
    await page.getByRole("button", { name: "Create election", exact: true }).click();

    await expect.poll(() => api.calls("POST", "elections/create").length).toBe(1);
    expect(api.calls("POST", "elections/create")[0].postDataJSON()).toMatchObject({ isPrivate: false, allowsAnonymous: true });
    await expect(page.getByText("Public", { exact: true })).toBeVisible();
    await expect(page.getByText("Anyone with this link can vote without signing in, once per browser.")).toBeVisible();
  });

  test("editing keeps the setting", async ({ page, api, signIn }) => {
    api.json("GET", "elections/e1", makeElection({ ...ADMIN, ...PUBLIC }));
    await signIn();
    await page.goto("/edit-election?electionId=e1");
    await expect(anyoneRadio(page)).toBeChecked();
  });
});

test.describe("Voting without an account", () => {
  test.beforeEach(async ({ api }) => {
    api.json("GET", "elections/e1", makeElection(PUBLIC));
    api.json("GET", "users/authenticated", ANONYMOUS_VOTER);
    api.on("POST", "elections/vote", (route) => route.fulfill({ status: 200, body: "" }));
  });

  test("casts a ballot with an anonymous session that only starts on submit", async ({ page, api, auth }) => {
    await page.goto("/vote?electionId=e1");
    await expect(page.getByText("No account needed.")).toBeVisible();
    await expect(page.getByText("You must be signed in to cast a ballot.")).toBeHidden();
    await available(page).filter({ hasText: "Alice" }).click();
    expect(auth.calls.filter((c) => c.method === "accounts:signUp")).toHaveLength(0);

    await submitBallot(page);
    await expect(page.getByText("Your ballot was submitted")).toBeVisible();
    expect(auth.calls.filter((c) => c.method === "accounts:signUp")).toHaveLength(1);
    const [vote] = api.calls("POST", "elections/vote");
    const token = vote.headers()["authorization"].replace("Bearer ", "");
    const claims = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    expect(claims.firebase.sign_in_provider).toBe("anonymous");
    expect(vote.postDataJSON()).toEqual([{ candidateId: "a", rank: 1 }, { candidateId: "b", rank: 2 }]);
  });

  test("the app still treats them as signed out, and remembers that they voted", async ({ page, api }) => {
    await page.goto("/vote?electionId=e1");
    await submitBallot(page);
    await expect(page.getByText("Your ballot was submitted")).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign In" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign Out" })).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("cascade.signedInUid"))).toBeNull();

    api.json("GET", "elections/e1", makeElection({ ...PUBLIC, voters: [ANONYMOUS_VOTER.id] }));
    await page.reload();
    await expect(page.getByRole("heading", { name: "You've already voted in this election" })).toBeVisible();

    // The session doesn't get them into other elections, and isn't an account.
    api.json("GET", "elections/e2", makeElection({ id: "e2" }));
    await page.goto("/vote?electionId=e2");
    await expect(page.getByText("You must be signed in to cast a ballot.")).toBeVisible();
    await expect(castVote(page)).toBeHidden();
    await page.goto("/");
    await expect(page.getByRole("link", { name: "Sign In" })).toBeVisible();
    expect(api.calls("GET", "elections")).toHaveLength(0);
  });

  test("they can sign in to a real account afterwards", async ({ page }) => {
    await page.goto("/vote?electionId=e1");
    await submitBallot(page);
    await expect(page.getByText("Your ballot was submitted")).toBeVisible();
    await page.goto("/sign-in");
    await signInViaForm(page, TEST_USER.email, TEST_USER.password);
    await expect(page.getByRole("button", { name: "Sign Out" })).toBeVisible();
  });

  test("a signed-in voter uses their account", async ({ page, api, auth, signIn }) => {
    api.json("GET", "users/authenticated", CURRENT_USER);
    await signIn();
    await page.goto("/vote?electionId=e1");
    await submitBallot(page);
    await expect(page.getByText("Your ballot was submitted")).toBeVisible();
    await expect(page.getByText("No account needed.")).toHaveCount(0);
    expect(auth.calls.filter((c) => c.method === "accounts:signUp")).toHaveLength(0);
  });

  for (const { error, message } of [
    { error: "ADMIN_ONLY_OPERATION", message: "Voting without an account isn't available right now. Sign in to vote instead." },
    { error: "TOO_MANY_ATTEMPTS_TRY_LATER", message: "Too many people on your network have voted in the last hour." },
  ]) {
    test(`says what to do when Firebase refuses with ${error}`, async ({ page, api, auth }) => {
      auth.anonymousError = error;
      await page.goto("/vote?electionId=e1");
      await submitBallot(page);
      await expect(page.locator("p[role=alert]")).toContainText(message);
      await expect(page.getByRole("link", { name: "sign in to vote" })).toHaveAttribute("href", "/sign-in?electionId=e1");
      expect(api.calls("POST", "elections/vote")).toHaveLength(0);
    });
  }

  test("asks them to sign in if public voting was turned off meanwhile", async ({ page, api }) => {
    api.json("POST", "elections/vote", { error: "sign_in_required", message: "Sign in to vote in this election." }, 403);
    await page.goto("/vote?electionId=e1");
    await submitBallot(page);
    await expect(page.getByText("Sign in to vote in this election.")).toBeVisible();
    await expect(page.getByText("You must be signed in to cast a ballot.")).toBeVisible();
    await expect(castVote(page)).toBeHidden();
  });
});

test("the results count voters without a name instead of listing their ids", async ({ page, api }) => {
  const results = closedResults(PUBLIC);
  results.voters = [{ id: "u1", name: "Pat" }, { id: "u2", name: "" }, { id: "u3", name: "" }];
  api.json("GET", "elections/results", results);
  await page.goto("/view-results?electionId=e1");
  await page.getByText("Voters (3)").click();
  await expect(page.getByRole("list", { name: "Who voted" }).getByRole("listitem")).toHaveText(["Pat", "2 anonymous voters"]);
});
