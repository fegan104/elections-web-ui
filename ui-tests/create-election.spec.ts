import { test, expect, openResults, CURRENT_USER, electionNameInput, candidateInput, candidateNames, addCandidates } from "./support/fixtures";
import type { Page } from "@playwright/test";

const save = (page: Page) => page.getByRole("button", { name: "Create election", exact: true });
const seatsInput = (page: Page) => page.getByLabel("Seats to fill");
const seatsHint = "How many candidates will be elected. This can't be changed once someone has voted.";

test.describe("Create election", () => {
  test("Create stays disabled, and says why, until there is a name and at least one candidate", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await expect(save(page)).toBeDisabled();
    await expect(page.getByText("Add an election name and a candidate to continue.")).toBeVisible();
    await electionNameInput(page).fill("Board election");
    await expect(save(page)).toBeDisabled();
    await expect(page.getByText("Add a candidate to continue.")).toBeVisible();
    await candidateInput(page, 1).fill("Alice");
    await expect(save(page)).toBeEnabled();
    await expect(page.getByText(/to continue\.$/)).toHaveCount(0);
    await electionNameInput(page).fill("");
    await expect(save(page)).toBeDisabled();
    await expect(page.getByText("Add an election name to continue.")).toBeVisible();
  });

  test("starts with two empty candidate rows, and Enter moves down them, adding rows at the end", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await expect.poll(() => candidateNames(page)).toEqual(["", ""]);
    await candidateInput(page, 1).fill("Alice");
    const row = (await candidateInput(page, 1).boundingBox())!;
    await page.keyboard.press("Enter");
    await expect(candidateInput(page, 2)).toBeFocused();
    // A filled-in row stays the same field in the same place.
    expect(await candidateInput(page, 1).boundingBox()).toEqual(row);
    // Enter on the empty last row doesn't pile up more empty rows, or submit the form.
    await page.keyboard.press("Enter");
    await expect.poll(() => candidateNames(page)).toEqual(["Alice", ""]);
    await page.keyboard.type("Bob");
    await page.keyboard.press("Enter");
    await expect(candidateInput(page, 3)).toBeFocused();
    await page.keyboard.type("Carmen");
    await expect.poll(() => candidateNames(page)).toEqual(["Alice", "Bob", "Carmen"]);
    await expect(page).toHaveURL(/\/create-election/);
  });

  test("Add candidate adds an empty row, and rows can be removed down to the last one", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await addCandidates(page, ["Alice", "Bob"]);
    await page.getByRole("button", { name: "Add candidate" }).click();
    await expect(candidateInput(page, 3)).toBeFocused();
    await page.getByRole("button", { name: "Remove candidate 3" }).click();
    await expect(candidateInput(page, 2)).toBeFocused();
    const width = (await candidateInput(page, 1).boundingBox())!.width;
    await page.getByRole("button", { name: "Remove Alice" }).click();
    await expect.poll(() => candidateNames(page)).toEqual(["Bob"]);
    await expect(candidateInput(page, 1)).toBeFocused();
    await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(0);
    expect((await candidateInput(page, 1).boundingBox())!.width).toBe(width);
  });

  test("a description is opened with a button, and needs a name", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await electionNameInput(page).fill("Board election");
    await addCandidates(page, ["Alice"]);
    await expect(page.getByLabel(/^Description/)).toHaveCount(0);
    await page.getByRole("button", { name: "Add description for candidate 2" }).click();
    const description = page.getByLabel("Description (optional) for candidate 2");
    await expect(description).toBeFocused();
    await expect(save(page)).toBeEnabled();
    await description.fill("Chair since 2020\nand treasurer");
    await expect(description).toHaveValue("Chair since 2020 and treasurer");
    await expect(page.getByText("Enter a name or remove this candidate.")).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await candidateInput(page, 2).fill("Bob");
    await expect(save(page)).toBeEnabled();
  });

  test("seats default to 1 and must not exceed the number of candidates", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await electionNameInput(page).fill("Board election");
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

    await electionNameInput(page).fill("Board election");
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
    await electionNameInput(page).fill("Board election");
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
    await electionNameInput(page).fill("Board election");
    await addCandidates(page, ["Alice", "Bob", "Carmen"]);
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
    await electionNameInput(page).fill("Board election");
    await addCandidates(page, ["Alice"]);
    await save(page).click();
    await expect(page.getByText("An election needs a name.")).toBeVisible();
    await expect(page).toHaveURL(/\/create-election/);
  });

  test("a signed-out user cannot create an election and is not redirected", async ({ page, api }) => {
    await page.goto("/create-election");
    await electionNameInput(page).fill("Board election");
    await addCandidates(page, ["Alice"]);
    await save(page).click();
    await page.waitForTimeout(500);
    expect(api.calls("POST", "elections/create")).toHaveLength(0);
    await expect(page).toHaveURL(/\/create-election/);
  });
});
