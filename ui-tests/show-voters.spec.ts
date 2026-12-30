import { test, expect, makeElection, openResults, CURRENT_USER, electionNameInput, addCandidates } from "./support/fixtures";
import type { Page } from "@playwright/test";

const showVotersSwitch = (page: Page) => page.getByRole("switch", { name: "Show who voted" });
const ADMIN = { administrators: [CURRENT_USER.id] };

test.describe("Show who voted setting", () => {
  test("is on by default, works with or without invite only, and is sent on create", async ({ page, api, signIn }) => {
    api.json("POST", "elections/create", makeElection({ id: "new-1", ...ADMIN, showVoters: false }));
    api.json("GET", "elections/results", openResults({ id: "new-1", ...ADMIN, showVoters: false }));
    api.json("GET", "elections/guest-voters", []);
    await signIn();
    await page.goto("/create-election");
    await electionNameInput(page).fill("Board election");
    await addCandidates(page, ["Alice", "Bob"]);

    await expect(showVotersSwitch(page)).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("The results list the names of voters who signed in or were invited")).toBeVisible();
    // Invite only doesn't change it: the two settings are independent.
    await page.getByRole("radio", { name: "Invite only" }).click();
    await expect(showVotersSwitch(page)).toHaveAttribute("aria-checked", "true");
    await expect(page.getByText("The results list the names of everyone who voted")).toBeVisible();
    await page.getByRole("radio", { name: "Anyone with the link" }).click();
    await showVotersSwitch(page).click();
    await expect(page.getByText("The results only say how many people voted.")).toBeVisible();
    await page.getByRole("button", { name: "Create election", exact: true }).click();

    await expect.poll(() => api.calls("POST", "elections/create").length).toBe(1);
    expect(api.calls("POST", "elections/create")[0].postDataJSON()).toMatchObject({ isPrivate: false, showVoters: false });
  });

  test("an election from an older API without the setting shows voters", async ({ page, api, signIn }) => {
    const { showVoters: _omit, ...election } = makeElection({ ...ADMIN });
    void _omit;
    api.json("GET", "elections/e1", election);
    await signIn();
    await page.goto("/edit-election?electionId=e1");
    await expect(showVotersSwitch(page)).toHaveAttribute("aria-checked", "true");
  });

  test("after people vote, names can still be hidden", async ({ page, api, signIn }) => {
    const election = makeElection({ ...ADMIN, voters: ["u1"], showVoters: true });
    api.json("GET", "elections/e1", election);
    api.json("POST", "elections/edit", { ...election, showVoters: false });
    api.json("GET", "elections/results", openResults({ ...ADMIN, showVoters: false }));
    api.json("GET", "elections/guest-voters", []);
    await signIn();
    await page.goto("/edit-election?electionId=e1");
    await expect(electionNameInput(page)).toBeDisabled();
    await expect(showVotersSwitch(page)).toBeEnabled();
    await showVotersSwitch(page).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect.poll(() => api.calls("POST", "elections/edit").length).toBe(1);
    expect(api.calls("POST", "elections/edit")[0].postDataJSON()).toMatchObject({ showVoters: false });
  });

  test("after people vote with names hidden, they can't be shown", async ({ page, api, signIn }) => {
    api.json("GET", "elections/e1", makeElection({ ...ADMIN, voters: ["u1"], showVoters: false }));
    await signIn();
    await page.goto("/edit-election?electionId=e1");
    await expect(showVotersSwitch(page)).toBeDisabled();
    await expect(showVotersSwitch(page)).toHaveAttribute("aria-checked", "false");
    await expect(page.getByText("People have voted with their names hidden, so they stay hidden.")).toBeVisible();
  });
});
