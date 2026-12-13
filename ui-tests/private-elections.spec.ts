import { test, expect, makeElection, openResults, CURRENT_USER } from "./support/fixtures";
import type { Page } from "@playwright/test";

const inviteOnlySwitch = (page: Page) => page.getByRole("switch", { name: "Invite only" });
const available = (page: Page) => page.locator("h4", { hasText: "Available Candidates" }).locator("..").locator("li button");
const reviewDialog = (page: Page) => page.getByRole("dialog", { name: "Review your ballot" });

const PRIVATE = { isPrivate: true };

test.describe("Creating an invite-only election", () => {
  test("the switch is off by default and turning it on sends isPrivate", async ({ page, api, signIn }) => {
    api.json("POST", "elections/create", makeElection({ id: "new-1", administrators: [CURRENT_USER.id], ...PRIVATE }));
    api.json("GET", "elections/results", openResults({ id: "new-1", administrators: [CURRENT_USER.id], ...PRIVATE }));
    api.json("GET", "elections/guest-voters", []);
    await signIn();
    await page.goto("/create-election");
    await page.getByPlaceholder("Election Name").fill("Board election");
    for (const name of ["Alice", "Bob"]) {
      await page.getByPlaceholder("Candidate name").fill(name);
      await page.getByPlaceholder("Candidate name").press("Enter");
    }

    await expect(inviteOnlySwitch(page)).toHaveAttribute("aria-checked", "false");
    await expect(page.getByText("Off: anyone with the voting link can sign in and vote.")).toBeVisible();
    await inviteOnlySwitch(page).click();
    await expect(inviteOnlySwitch(page)).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("Only people you invite can vote")).toBeVisible();
    await page.getByRole("button", { name: "Save", exact: true }).click();

    await expect.poll(() => api.calls("POST", "elections/create").length).toBe(1);
    expect(api.calls("POST", "elections/create")[0].postDataJSON()).toEqual({
      name: "Board election",
      candidates: [{ name: "Alice", description: null }, { name: "Bob", description: null }],
      numWinners: 1,
      closesAt: null,
      isPrivate: true,
    });

    // No public link or QR code to share: the invites are the way in.
    await expect(page).toHaveURL(/\/view-results\?electionId=new-1&created=1$/);
    await expect(page.getByText("Invite only", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Invites" })).toBeVisible();
    await expect(page.getByLabel("Voting link")).toHaveCount(0);
    await expect(page.getByRole("img", { name: "QR code for the voting link" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Vote", exact: true })).toHaveCount(0);
    await expect(page.getByText("To vote yourself, send yourself an invite.")).toBeVisible();
  });

  test("duplicating and editing keep the setting", async ({ page, api, signIn }) => {
    api.json("GET", "elections/e1", makeElection({ administrators: [CURRENT_USER.id], ...PRIVATE }));
    api.json("POST", "elections/edit", makeElection({ administrators: [CURRENT_USER.id], ...PRIVATE }));
    api.json("GET", "elections/results", openResults({ administrators: [CURRENT_USER.id], ...PRIVATE }));
    api.json("GET", "elections/guest-voters", []);
    await signIn();

    await page.goto("/create-election?from=e1");
    await expect(inviteOnlySwitch(page)).toHaveAttribute("aria-checked", "true");

    await page.goto("/edit-election?electionId=e1");
    await expect(inviteOnlySwitch(page)).toHaveAttribute("aria-checked", "true");
    await inviteOnlySwitch(page).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect.poll(() => api.calls("POST", "elections/edit").length).toBe(1);
    expect(api.calls("POST", "elections/edit")[0].postDataJSON()).toMatchObject({ isPrivate: false });
  });

  test("once someone has voted the setting is locked", async ({ page, api, signIn }) => {
    api.json("GET", "elections/e1", makeElection({ administrators: [CURRENT_USER.id], voters: ["u1"], ...PRIVATE }));
    await signIn();
    await page.goto("/edit-election?electionId=e1");
    await expect(inviteOnlySwitch(page)).toBeDisabled();
  });
});

test.describe("Voting in an invite-only election", () => {
  test.beforeEach(async ({ api }) => {
    api.json("GET", "elections/e1", makeElection(PRIVATE));
  });

  test("the public link shows no ballot, even to someone signed in", async ({ page, api, signIn }) => {
    await signIn();
    await page.goto("/vote?electionId=e1");
    await expect(page.getByRole("heading", { name: "This election is invite only" })).toBeVisible();
    await expect(page.getByText("Open the link from your invite, or ask the organizer for one.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Cast Vote" })).toHaveCount(0);
    expect(api.calls("POST", "elections/vote")).toHaveLength(0);
  });

  test("signed out, it doesn't ask people to sign in", async ({ page }) => {
    await page.goto("/vote?electionId=e1");
    await expect(page.getByRole("heading", { name: "This election is invite only" })).toBeVisible();
    await expect(page.getByText("You must be signed in to cast a ballot.")).toHaveCount(0);
  });

  test("an invite link votes as usual", async ({ page, api }) => {
    api.json("GET", "elections/guest-voter", { label: "Ada", hasVoted: false });
    api.on("POST", "elections/guest-vote", (route) => route.fulfill({ status: 200, body: "" }));
    await page.goto("/vote?electionId=e1&code=abc123");
    await expect(page.getByText("Voting as Ada")).toBeVisible();
    await available(page).filter({ hasText: "Bob" }).click();
    await page.getByRole("button", { name: "Cast Vote" }).click();
    await reviewDialog(page).getByRole("button", { name: "Submit ballot" }).click();
    await expect(page.getByText("Your ballot was submitted")).toBeVisible();
    expect(api.calls("POST", "elections/guest-vote")).toHaveLength(1);
  });

  test("an election made private after the page loaded explains the API's refusal", async ({ page, api, signIn }) => {
    api.json("GET", "elections/e1", makeElection());
    api.json("POST", "elections/vote", { error: "invite_only", message: "This election is invite-only. Vote with the link from your invite." }, 403);
    await signIn();
    await page.goto("/vote?electionId=e1");
    await available(page).filter({ hasText: "Bob" }).click();
    await page.getByRole("button", { name: "Cast Vote" }).click();
    await reviewDialog(page).getByRole("button", { name: "Submit ballot" }).click();
    await expect(page.getByRole("heading", { name: "This election is invite only" })).toBeVisible();
  });

  test("results pages offer no Vote button", async ({ page, api }) => {
    api.json("GET", "elections/results", openResults(PRIVATE));
    await page.goto("/view-results?electionId=e1");
    await expect(page.getByText("Only invited people can vote, with the link from their invite.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Vote", exact: true })).toHaveCount(0);
  });
});
