import { test, expect } from "./support/fixtures";

test.describe("Editing the display name", () => {
  test("it can't be cleared, and nothing else is saved while it's blank", async ({ page, auth, signIn }) => {
    await signIn();
    await page.goto("/profile");
    const name = page.getByLabel("Display Name");
    await expect(name).toHaveValue("Test Voter");
    await page.getByLabel("Email").fill("new@example.com");

    for (const blank of ["", "   "]) {
      await name.fill(blank);
      await page.getByRole("button", { name: "Save Changes" }).click();
      await expect(page.getByText("Enter a display name.")).toBeVisible();
      await expect(name).toHaveAttribute("aria-invalid", "true");
    }
    expect(auth.calls.filter((c) => c.method === "accounts:update")).toHaveLength(0);

    // Typing clears the error.
    await name.fill("A");
    await expect(page.getByText("Enter a display name.")).toHaveCount(0);
  });

  test("a new name is saved without the spaces around it", async ({ page, auth, signIn }) => {
    await signIn();
    await page.goto("/profile");
    const name = page.getByLabel("Display Name");
    await expect(name).toHaveValue("Test Voter");
    await name.fill("  Ada Lovelace ");
    await page.getByRole("button", { name: "Save Changes" }).click();
    await expect(page.getByText("Profile updated successfully.")).toBeVisible();
    expect(auth.calls.filter((c) => c.method === "accounts:update").map((c) => c.body.displayName)).toEqual(["Ada Lovelace"]);
  });
});
