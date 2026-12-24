import { test, expect, openResults, CURRENT_USER, electionNameInput, candidateNames, candidateDialog, addCandidates, editCandidate } from "./support/fixtures";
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
    await addCandidates(page, ["Alice"]);
    await expect(save(page)).toBeEnabled();
    await expect(page.getByText(/to continue\.$/)).toHaveCount(0);
    await electionNameInput(page).fill("");
    await expect(save(page)).toBeDisabled();
    await expect(page.getByText("Add an election name to continue.")).toBeVisible();
  });

  test("several candidates can be added without leaving the dialog, using the keyboard or Add another", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await expect(page.getByText("No candidates yet.")).toBeVisible();
    const add = page.getByRole("button", { name: "Add candidate" });
    await add.click();
    const dialog = candidateDialog(page);
    const name = dialog.getByLabel("Name");
    await expect(name).toBeFocused();
    await name.fill(" Alice ");
    await dialog.getByLabel("Description (optional)").fill("Chair since 2020\nand treasurer");
    await dialog.getByRole("button", { name: "Add another" }).click();
    await expect(dialog.getByText("Alice added.")).toBeVisible();
    await expect(name).toBeFocused();
    await expect(name).toHaveValue("");
    await expect(dialog.getByLabel("Description (optional)")).toHaveValue("");
    // Enter adds and closes, without submitting the election, and leaves focus ready for the next one.
    await page.keyboard.type("Bob");
    await page.keyboard.press("Enter");
    await expect(dialog).toBeHidden();
    await expect(add).toBeFocused();
    await expect.poll(() => candidateNames(page)).toEqual(["Alice", "Bob"]);
    await expect(page.getByText("Chair since 2020 and treasurer")).toBeVisible();
    await expect(page).toHaveURL(/\/create-election/);
  });

  test("the dialog refuses blank and repeated names, and Cancel or Escape changes nothing", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await addCandidates(page, ["Alice"]);
    await page.getByRole("button", { name: "Add candidate" }).click();
    const dialog = candidateDialog(page);
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog.getByText("Enter a name.")).toBeVisible();
    await dialog.getByLabel("Name").fill("Alice");
    await expect(dialog.getByText("Enter a name.")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Add another" }).click();
    await expect(dialog.getByText("Each candidate needs a different name.")).toBeVisible();
    await dialog.getByLabel("Name").fill("Bob");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole("button", { name: "Edit Alice" }).click();
    await candidateDialog(page, "Edit candidate").getByLabel("Name").fill("Someone else");
    await page.keyboard.press("Escape");
    await expect(candidateDialog(page, "Edit candidate")).toBeHidden();
    await expect.poll(() => candidateNames(page)).toEqual(["Alice"]);
  });

  test("a candidate can be renamed and given a description after adding", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await addCandidates(page, ["Alice", "Bbo"]);
    await editCandidate(page, "Bbo", { name: "Bob", description: "Runs the community garden" });
    await expect.poll(() => candidateNames(page)).toEqual(["Alice", "Bob"]);
    await expect(page.getByText("Runs the community garden")).toBeVisible();
    // Saving under its own name isn't a repeat.
    await editCandidate(page, "Bob", { description: "" });
    await expect(page.getByText("Runs the community garden")).toHaveCount(0);
  });

  test("candidates are removed from their row or the dialog, and Undo puts them back in place", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    await addCandidates(page, ["Alice", "Bob", "Carmen"]);
    await editCandidate(page, "Bob", { description: "Treasurer" });
    await page.getByRole("button", { name: "Remove Bob" }).click();
    await expect.poll(() => candidateNames(page)).toEqual(["Alice", "Carmen"]);
    await expect(page.getByRole("button", { name: "Edit Carmen" })).toBeFocused();
    await page.getByRole("status").filter({ hasText: 'Removed "Bob"' }).getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => candidateNames(page)).toEqual(["Alice", "Bob", "Carmen"]);
    await expect(page.getByText("Treasurer")).toBeVisible();

    await page.getByRole("button", { name: "Edit Carmen" }).click();
    await candidateDialog(page, "Edit candidate").getByRole("button", { name: "Remove" }).click();
    await expect.poll(() => candidateNames(page)).toEqual(["Alice", "Bob"]);
    // Adding someone ends the chance to undo, so the same name can't end up on the list twice.
    await addCandidates(page, ["Carmen"]);
    await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
    for (const name of ["Alice", "Bob", "Carmen"]) await page.getByRole("button", { name: `Remove ${name}` }).click();
    await expect(page.getByText("No candidates yet.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add candidate" })).toBeFocused();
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

  test("button text is centered on its letters, in line with the icon", async ({ page, api }) => {
    void api;
    await page.goto("/create-election");
    const button = page.getByRole("button", { name: "Add candidate" });
    const text = (await button.getByText("Add candidate").boundingBox())!;
    const icon = (await button.locator("svg").boundingBox())!;
    const box = (await button.boundingBox())!;
    const middle = (b: { y: number, height: number }) => b.y + b.height / 2;
    // Trimmed to the capital letters, so it's shorter than the 14px font size.
    expect(text.height).toBeLessThan(14);
    expect(Math.abs(middle(text) - middle(box))).toBeLessThan(0.5);
    expect(Math.abs(middle(text) - middle(icon))).toBeLessThan(0.5);
    expect(box.height).toBe(44);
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
      allowsAnonymous: false,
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
