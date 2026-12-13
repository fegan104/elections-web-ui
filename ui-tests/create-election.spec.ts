import { test, expect, openResults, CURRENT_USER } from "./support/fixtures";
import type { Page } from "@playwright/test";

const nameInput = (page: Page) => page.getByPlaceholder("Election Name");
const candidateInput = (page: Page) => page.getByPlaceholder("Candidate name");
const candidateNameInputs = (page: Page) => page.getByRole("list", { name: "Candidates" }).getByLabel(/^Candidate \d+ name$/);
const candidateNames = (page: Page) => candidateNameInputs(page).evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
const save = (page: Page) => page.getByRole("button", { name: "Save" });
const seatsInput = (page: Page) => page.getByLabel("Seats to fill");
const seatsHint = "How many candidates will be elected. This can't be changed once someone has voted.";
const addCandidates = async (page: Page, names: string[]) => {
  for (const name of names) {
    await candidateInput(page).fill(name);
    await candidateInput(page).press("Enter");
  }
};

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

  test("adds candidates with Enter or Add, ignores blanks and duplicates, and removes with the remove button", async ({ page, api }) => {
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
    await expect.poll(() => candidateNames(page)).toEqual(["Alice", "Bob"]);

    // Enter in the candidate box must not submit the form.
    await expect(page).toHaveURL(/\/create-election/);

    await page.getByRole("button", { name: "Remove Alice" }).click();
    await expect.poll(() => candidateNames(page)).toEqual(["Bob"]);
  });

  test("seats default to 1 and must not exceed the number of candidates", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await nameInput(page).fill("Board election");
    await addCandidates(page, ["Alice", "Bob"]);
    const seats = seatsInput(page);
    await expect(seats).toHaveValue("1");
    await expect(seats).toHaveAttribute("aria-invalid", "false");
    await seats.fill("3");
    await expect(page.getByText("There are only 2 candidates. Add more candidates or fill 2 seats or fewer.")).toBeVisible();
    await expect(seats).toHaveAttribute("aria-invalid", "true");
    await expect(save(page)).toBeDisabled();
    await seats.fill("2");
    await expect(save(page)).toBeEnabled();
  });

  test("the seats stepper arrows change the value, even before candidates are added", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    const seats = seatsInput(page);
    await seats.focus();
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowUp");
    await expect(seats).toHaveValue("3");
    // No error yet: there are no candidates to compare against.
    await expect(seats).toHaveAttribute("aria-invalid", "false");
    await expect(page.getByText(seatsHint)).toBeVisible();

    await nameInput(page).fill("Board election");
    await addCandidates(page, ["Alice", "Bob", "Carmen"]);
    await seats.focus();
    await page.keyboard.press("ArrowDown");
    await expect(seats).toHaveValue("2");
    await expect(save(page)).toBeEnabled();
    // The stepper never goes below 1.
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(seats).toHaveValue("1");
  });

  test("the seats error clears as soon as the value becomes valid", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await nameInput(page).fill("Board election");
    await addCandidates(page, ["Alice", "Bob"]);
    const seats = seatsInput(page);

    // Typing over a bad value, key by key.
    await seats.fill("");
    await expect(page.getByText("Enter a whole number, 1 or more.")).toBeVisible();
    await seats.pressSequentially("2");
    await expect(page.getByText(seatsHint)).toBeVisible();
    await expect(seats).toHaveAttribute("aria-invalid", "false");
    await expect(save(page)).toBeEnabled();

    // Too many seats, then stepping back down with the arrow.
    await seats.fill("3");
    await expect(seats).toHaveAttribute("aria-invalid", "true");
    await seats.focus();
    await page.keyboard.press("ArrowDown");
    await expect(seats).toHaveValue("2");
    await expect(page.getByText(seatsHint)).toBeVisible();

    // Too many seats, then adding the missing candidate.
    await seats.fill("3");
    await expect(seats).toHaveAttribute("aria-invalid", "true");
    await addCandidates(page, ["Carmen"]);
    await expect(page.getByText(seatsHint)).toBeVisible();
    await expect(save(page)).toBeEnabled();

    // Zero, negative and fractional values are errors.
    for (const bad of ["0", "-1", "1.5"]) {
      await seats.fill(bad);
      await expect(page.getByText("Enter a whole number, 1 or more.")).toBeVisible();
      await expect(save(page)).toBeDisabled();
    }
  });

  test("the card keeps its width while typing in the seats field", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    const card = page.locator("form").locator("..");
    const width = async () => (await card.boundingBox())!.width;
    const before = await width();
    const seats = seatsInput(page);
    for (const value of ["", "3", "0", "12", "1"]) {
      await seats.fill(value);
      expect(await width()).toBe(before);
    }
    await addCandidates(page, ["Alice", "A candidate with a much longer name than the others"]);
    await seats.fill("5");
    expect(await width()).toBe(before);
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
    expect(request.postDataJSON()).toEqual({
      name: "Board election",
      candidates: [{ name: "Alice", description: null }, { name: "Bob", description: null }, { name: "Carmen", description: null }],
      numWinners: 2,
      closesAt: null,
      isPrivate: false,
      showVoters: true,
    });
    expect(request.headers()["authorization"]).toMatch(/^Bearer ey/);
    await expect(page).toHaveURL(/\/view-results\?electionId=new-1&created=1$/);
    await expect(page.getByRole("status").filter({ hasText: "Your election is ready" })).toBeVisible();
    await expect(page.getByLabel("Voting link", { exact: true })).toBeVisible();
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
