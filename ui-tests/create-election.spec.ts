import { test, expect, openResults, CURRENT_USER } from "./support/fixtures";
import type { Page } from "@playwright/test";

const nameInput = (page: Page) => page.getByPlaceholder("Election Name");
const candidateInput = (page: Page) => page.getByPlaceholder("Candidate name");
const candidates = (page: Page) => page.locator("form ul li");
const save = (page: Page) => page.getByRole("button", { name: "Save" });

test.describe("Create election", () => {
  test("Save stays disabled until there is a name and at least one candidate", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await expect(save(page)).toBeDisabled();
    await nameInput(page).fill("Board election");
    await expect(save(page)).toBeDisabled();
    await candidateInput(page).fill("Alice");
    await page.getByRole("button", { name: "Add" }).click();
    await expect(save(page)).toBeEnabled();
    await nameInput(page).fill("");
    await expect(save(page)).toBeDisabled();
  });

  test("adds candidates with Enter or Add, ignores blanks and duplicates, and removes on click", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await candidateInput(page).fill("Alice");
    await candidateInput(page).press("Enter");
    await expect(candidateInput(page)).toHaveValue("");
    await candidateInput(page).fill("Bob");
    await page.getByRole("button", { name: "Add" }).click();
    await candidateInput(page).fill("   ");
    await page.getByRole("button", { name: "Add" }).click();
    await candidateInput(page).fill("Alice");
    await candidateInput(page).press("Enter");
    await expect(candidates(page)).toHaveText(["Alice", "Bob"]);

    // Enter in the candidate box must not submit the form.
    await expect(page).toHaveURL(/\/create-election/);

    await candidates(page).filter({ hasText: "Alice" }).click();
    await expect(candidates(page)).toHaveText(["Bob"]);
  });

  test("seats default to 1 and must not exceed the number of candidates", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await nameInput(page).fill("Board election");
    for (const name of ["Alice", "Bob"]) {
      await candidateInput(page).fill(name);
      await candidateInput(page).press("Enter");
    }
    const seats = page.getByLabel("Seats to fill");
    await expect(seats).toHaveValue("1");
    await seats.fill("3");
    await expect(page.getByText("Choose between 1 and 2, the number of candidates.")).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await seats.fill("2");
    await expect(save(page)).toBeEnabled();
  });

  test("saves the election with the user's token and opens it with the link ready to share", async ({ page, api, signIn }) => {
    api.json("POST", "elections/create", { id: "new-1", name: "Board election", isOpen: true, candidates: [], voters: [], administrators: [CURRENT_USER.id], numWinners: 2 });
    api.json("GET", "elections/results", openResults({ id: "new-1", administrators: [CURRENT_USER.id], numWinners: 2 }));
    await signIn();
    await page.goto("/create-election");
    await nameInput(page).fill("Board election");
    for (const name of ["Alice", "Bob", "Carmen"]) {
      await candidateInput(page).fill(name);
      await candidateInput(page).press("Enter");
    }
    await page.getByLabel("Seats to fill").fill("2");
    await save(page).click();

    await expect.poll(() => api.calls("POST", "elections/create").length).toBe(1);
    const request = api.calls("POST", "elections/create")[0];
    expect(request.postDataJSON()).toEqual({ name: "Board election", candidates: ["Alice", "Bob", "Carmen"], numWinners: 2 });
    expect(request.headers()["authorization"]).toMatch(/^Bearer ey/);
    await expect(page).toHaveURL(/\/view-results\?electionId=new-1&created=1$/);
    await expect(page.getByRole("heading", { name: "Your election is ready" })).toBeVisible();
  });

  test("an error from the API is shown", async ({ page, api, signIn }) => {
    api.json("POST", "elections/create", { error: "invalid_election", message: "An election needs a name." }, 400);
    await signIn();
    await page.goto("/create-election");
    await nameInput(page).fill("Board election");
    await candidateInput(page).fill("Alice");
    await candidateInput(page).press("Enter");
    await save(page).click();
    await expect(page.getByText("An election needs a name.")).toBeVisible();
    await expect(page).toHaveURL(/\/create-election/);
  });

  test("a signed-out user cannot create an election and is not redirected", async ({ page, api }) => {
    await page.goto("/create-election");
    await nameInput(page).fill("Board election");
    await candidateInput(page).fill("Alice");
    await candidateInput(page).press("Enter");
    await save(page).click();
    await page.waitForTimeout(500);
    expect(api.calls("POST", "elections/create")).toHaveLength(0);
    await expect(page).toHaveURL(/\/create-election/);
  });
});
