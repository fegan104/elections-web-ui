import { test, expect, makeElection, FakeElectionsApi } from "./support/fixtures";
import type { Election } from "../src/data/model/models";
import type { Locator, Page } from "@playwright/test";

/** Serves the elections list from `elections` and flips `isArchived` on archive/unarchive, like the API. */
function mockArchiving(api: FakeElectionsApi, elections: Election[]) {
  api.on("GET", "elections", (route) => route.fulfill({ json: elections }));
  for (const [path, archived] of [["elections/archive", true], ["elections/unarchive", false]] as const) {
    api.on("POST", path, (route, request) => {
      const id = new URL(request.url()).searchParams.get("electionId");
      const election = elections.find((e) => e.id === id)!;
      election.isArchived = archived;
      return route.fulfill({ json: election });
    });
  }
}

const card = (page: Page, name: string) =>
  page.getByTestId("election-card").filter({ hasText: name });

/** Opens the card's overflow menu and picks `item`. */
async function chooseFromMenu(page: Page, inCard: Locator, name: string, item: "Archive" | "Unarchive") {
  await inCard.getByRole("button", { name: `More options for ${name}` }).click();
  await page.getByRole("menu", { name: `More options for ${name}` }).getByRole("menuitem", { name: item }).click();
}

test.describe("Archiving elections", () => {
  test("archiving moves an election to the Archived tab, and unarchiving brings it back", async ({ page, api, signIn }) => {
    const elections = [
      makeElection({ id: "old-1", name: "Old board", isOpen: false }),
      makeElection({ id: "new-1", name: "Board 2026", isOpen: true }),
    ];
    mockArchiving(api, elections);
    await signIn();

    await expect(page.getByRole("tab", { name: "Active" })).toHaveAttribute("aria-selected", "true");
    await expect(card(page, "Old board")).toBeVisible();
    await chooseFromMenu(page, card(page, "Old board"), "Old board", "Archive");

    await expect(card(page, "Old board")).toHaveCount(0);
    await expect(card(page, "Board 2026")).toBeVisible();
    await expect(page.getByTestId("archive-snackbar")).toContainText('Archived "Old board"');
    await expect(page.getByRole("tab", { name: "Archived (1)" })).toBeVisible();
    await expect.poll(() => api.calls("POST", "elections/archive").length).toBe(1);
    expect(new URL(api.calls("POST", "elections/archive")[0].url()).searchParams.get("electionId")).toBe("old-1");
    expect(api.calls("POST", "elections/archive")[0].headers()["authorization"]).toMatch(/^Bearer ey/);

    await page.getByRole("tab", { name: "Archived (1)" }).click();
    await expect(card(page, "Board 2026")).toHaveCount(0);
    const archived = card(page, "Old board");
    await expect(archived).toBeVisible();
    // Archived elections still open as usual.
    await expect(archived.getByRole("link", { name: "View Results" })).toHaveAttribute("href", "/view-results?electionId=old-1");

    await chooseFromMenu(page, archived, "Old board", "Unarchive");
    await expect(card(page, "Old board")).toHaveCount(0);
    await expect(page.getByText("No archived elections")).toBeVisible();
    await expect(page.getByTestId("archive-snackbar")).toContainText('Unarchived "Old board"');
    await expect.poll(() => api.calls("POST", "elections/unarchive").length).toBe(1);

    await page.getByRole("tab", { name: "Active" }).click();
    await expect(card(page, "Old board")).toBeVisible();
  });

  test("the overflow menu has one item, works from the keyboard, and closes on Escape or an outside click", async ({ page, api, signIn }) => {
    mockArchiving(api, [makeElection({ id: "e1", name: "Picnic vote" })]);
    await signIn();

    const more = card(page, "Picnic vote").getByRole("button", { name: "More options for Picnic vote" });
    await expect(more).toHaveAttribute("aria-haspopup", "menu");
    await expect(more).toHaveAttribute("aria-expanded", "false");
    await more.click();
    const menu = page.getByRole("menu", { name: "More options for Picnic vote" });
    await expect(menu.getByRole("menuitem")).toHaveCount(1);
    await expect(menu.getByRole("menuitem", { name: "Archive" })).toBeFocused();

    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(more).toBeFocused();

    await more.click();
    await page.getByRole("heading", { name: "Elections", exact: true }).click();
    await expect(menu).toHaveCount(0);
    expect(api.calls("POST", "elections/archive")).toHaveLength(0);

    // Keyboard: open with Enter, choose with Enter.
    await more.focus();
    await page.keyboard.press("Enter");
    await expect(menu.getByRole("menuitem", { name: "Archive" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(card(page, "Picnic vote")).toHaveCount(0);
    await expect.poll(() => api.calls("POST", "elections/archive").length).toBe(1);
  });

  test("Undo in the snackbar reverses an archive", async ({ page, api, signIn }) => {
    const elections = [makeElection({ id: "e1", name: "Picnic vote", isOpen: false })];
    mockArchiving(api, elections);
    await signIn();

    await chooseFromMenu(page, card(page, "Picnic vote"), "Picnic vote", "Archive");
    await expect(page.getByText("All your elections are archived")).toBeVisible();
    await page.getByTestId("archive-snackbar").getByRole("button", { name: "Undo" }).click();

    await expect(card(page, "Picnic vote")).toBeVisible();
    await expect(page.getByTestId("archive-snackbar")).toHaveCount(0);
    await expect.poll(() => api.calls("POST", "elections/unarchive").length).toBe(1);
    expect(elections[0].isArchived).toBe(false);
  });

  test("a failed archive puts the card back and says so", async ({ page, api, signIn }) => {
    api.json("GET", "elections", [makeElection({ id: "e1", name: "Picnic vote" })]);
    api.json("POST", "elections/archive", { error: "server_error", message: "Boom" }, 500);
    await signIn();

    await chooseFromMenu(page, card(page, "Picnic vote"), "Picnic vote", "Archive");
    await expect(page.getByTestId("archive-snackbar")).toContainText(`Couldn't archive "Picnic vote". Try again.`);
    await expect(card(page, "Picnic vote")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Archived (0)" })).toBeVisible();
  });

  test("the Archived tab survives going to results and back", async ({ page, api, signIn }) => {
    mockArchiving(api, [
      makeElection({ id: "old-1", name: "Old board", isOpen: false, isArchived: true }),
      makeElection({ id: "new-1", name: "Board 2026" }),
    ]);
    await signIn();

    await page.getByRole("tab", { name: "Archived (1)" }).click();
    await expect(page).toHaveURL(/#archived$/);
    await card(page, "Old board").getByRole("link", { name: "View Results" }).click();
    await expect(page).toHaveURL(/view-results/);
    await page.goBack();

    await expect(page.getByRole("tab", { name: "Archived (1)" })).toHaveAttribute("aria-selected", "true");
    await expect(card(page, "Old board")).toBeVisible();
    await expect(card(page, "Board 2026")).toHaveCount(0);
  });

  test("elections from an API without archiving all show as active", async ({ page, api, signIn }) => {
    const legacy = makeElection({ id: "e1", name: "Legacy poll" });
    delete legacy.isArchived;
    api.json("GET", "elections", [legacy]);
    await signIn();
    await expect(card(page, "Legacy poll")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Archived (0)" })).toBeVisible();
  });
});
