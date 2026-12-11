import { test, expect, closedResults } from "./support/fixtures";

const bodyColors = (page: import("@playwright/test").Page) =>
  page.evaluate(() => {
    const s = getComputedStyle(document.body);
    return { background: s.backgroundColor, color: s.color };
  });

test.describe("Dark mode", () => {
  test("follows the system light setting", async ({ page, api }) => {
    void api;
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/");
    expect(await bodyColors(page)).toEqual({ background: "rgb(250, 250, 250)", color: "rgb(23, 23, 23)" });
  });

  test("follows the system dark setting", async ({ page, api }) => {
    void api;
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/");
    expect(await bodyColors(page)).toEqual({ background: "rgb(18, 19, 24)", color: "rgb(227, 226, 233)" });
    // Switching the system setting while the page is open updates it without a reload.
    await page.emulateMedia({ colorScheme: "light" });
    expect((await bodyColors(page)).background).toBe("rgb(250, 250, 250)");
  });

  test("the browser bar color has a light and a dark variant", async ({ page, api }) => {
    void api;
    await page.goto("/");
    const metas = page.locator('meta[name="theme-color"]');
    await expect(metas).toHaveCount(2);
    await expect(page.locator('meta[name="theme-color"][media="(prefers-color-scheme: dark)"]')).toHaveAttribute("content", "#121318");
  });

  test("cards and chart labels use dark surfaces, not white", async ({ page, api }) => {
    api.json("GET", "elections/results", closedResults());
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/view-results?electionId=e1&numWinners=2");
    await expect(page.locator("figure")).toBeVisible();
    const white = "rgb(255, 255, 255)";
    const backgrounds = await page.locator("figure *, main *").evaluateAll((els) =>
      els.filter((el) => el.tagName !== "svg" && !el.closest("svg")).map((el) => getComputedStyle(el).backgroundColor));
    expect(backgrounds).not.toContain(white);
  });
});
