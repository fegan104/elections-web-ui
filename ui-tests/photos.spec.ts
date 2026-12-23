import { test, expect, PHOTOS, CURRENT_USER, ALICE, BOB, CARMEN, makeElection, openResults, closedResults, electionNameInput, candidateDialog, type FakeElectionsApi } from "./support/fixtures";
import type { Locator, Page } from "@playwright/test";

/** Draws `width` by `height` stripes (red, blue, red across the longer side) as an image file. */
async function stripedPhoto(page: Page, width: number, height: number) {
  const base64 = await page.evaluate(([w, h]) => {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "red";
    context.fillRect(0, 0, w, h);
    context.fillStyle = "blue";
    if (w > h) context.fillRect((w - h) / 2, 0, h, h);
    else context.fillRect(0, (h - w) / 2, w, w);
    return canvas.toDataURL("image/png").split(",")[1];
  }, [width, height]);
  return { name: "holiday.png", mimeType: "image/png", buffer: Buffer.from(base64, "base64") };
}

/** Serves every photo in the bucket except `missing`, and records what was asked for. */
async function servePhotos(page: Page, missing: string[] = []) {
  const loaded: string[] = [];
  await page.route(`${PHOTOS}**`, (route) => {
    const id = route.request().url().slice(PHOTOS.length).replace(".jpg", "");
    loaded.push(id);
    if (missing.includes(id)) return route.fulfill({ status: 404 });
    return route.fulfill({ path: "public/icons/icon-192.png", contentType: "image/png" });
  });
  return loaded;
}

/** Accepts uploads to `path`, answering with `ids` in turn. Returns what was sent. */
function acceptUploads(api: FakeElectionsApi, path: string, ids: string[]) {
  const sent: { type: string | undefined; authorization: string | undefined; body: Buffer | null }[] = [];
  api.on("POST", path, (route, request) => {
    sent.push({ type: request.headers()["content-type"], authorization: request.headers()["authorization"], body: request.postDataBuffer() });
    return route.fulfill({ status: 201, json: { id: ids[sent.length - 1] } });
  });
  return sent;
}

/** An avatar's photo. It's decorative, so it has no role to find it by. */
const photoIn = (locator: Locator, id: string) => locator.locator(`img[src="${PHOTOS}${id}.jpg"]`);

test.describe("Profile photo", () => {
  test("a picked photo is cropped, shrunk, saved at once and shown in the header", async ({ page, api, auth, signIn }) => {
    await servePhotos(page);
    const sent = acceptUploads(api, "users/photo", ["p1"]);
    await signIn();
    await page.goto("/profile");
    await expect(page.getByLabel("Photo URL")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Remove photo" })).toHaveCount(0);

    await page.locator("input[type=file]").setInputFiles(await stripedPhoto(page, 3000, 1500));
    await expect(photoIn(page.locator("main"), "p1")).toBeVisible();
    await expect(photoIn(page.getByRole("link", { name: "Test Voter" }), "p1")).toBeVisible();
    await expect(page.getByRole("button", { name: "Change photo" })).toBeVisible();
    expect(auth.calls.find((c) => c.method === "accounts:update")?.body.photoUrl).toBe(`${PHOTOS}p1.jpg`);

    expect(sent).toHaveLength(1);
    expect(sent[0].type).toBe("image/jpeg");
    expect(sent[0].authorization).toMatch(/^Bearer /);
    // What was sent: a 512 px square of only the blue middle.
    const image = await page.evaluate(async (base64) => {
      const img = new Image();
      img.src = `data:image/jpeg;base64,${base64}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(img, 0, 0);
      const pixel = (x: number) => Array.from(context.getImageData(x, 256, 1, 1).data.slice(0, 3));
      return { width: img.width, height: img.height, left: pixel(6), right: pixel(505) };
    }, sent[0].body!.toString("base64"));
    expect([image.width, image.height]).toEqual([512, 512]);
    for (const [red, , blue] of [image.left, image.right]) {
      expect(red).toBeLessThan(40);
      expect(blue).toBeGreaterThan(215);
    }
  });

  test("the photo can be removed", async ({ page, api, auth, signIn }) => {
    await servePhotos(page);
    acceptUploads(api, "users/photo", ["p1"]);
    api.status("DELETE", "users/photo", 204);
    await signIn();
    await page.goto("/profile");
    await page.locator("input[type=file]").setInputFiles(await stripedPhoto(page, 60, 60));
    await page.getByRole("button", { name: "Remove photo" }).click();
    await expect(page.getByRole("button", { name: "Add photo" })).toBeVisible();
    await expect(page.locator(`img[src^="${PHOTOS}"]`)).toHaveCount(0);
    expect(api.calls("DELETE", "users/photo")).toHaveLength(1);
    expect(auth.calls.filter((c) => c.method === "accounts:update").at(-1)?.body.photoUrl).toBe("");
  });

  test("a file that isn't a photo is refused without uploading, and the API's refusals are shown", async ({ page, api, signIn }) => {
    api.json("POST", "users/photo", { error: "photo_limit_reached", message: "You've uploaded 30 photos today, which is the limit. Try again tomorrow." }, 429);
    await signIn();
    await page.goto("/profile");
    const input = page.locator("input[type=file]");
    await input.setInputFiles({ name: "notes.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a photo") });
    await expect(page.getByText("That file isn't a photo we can read. Try a JPEG or PNG.")).toBeVisible();
    expect(api.calls("POST", "users/photo")).toHaveLength(0);

    await input.setInputFiles(await stripedPhoto(page, 60, 60));
    await expect(page.getByText("You've uploaded 30 photos today, which is the limit. Try again tomorrow.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add photo" })).toBeEnabled();
  });
});

test.describe("Candidate photos in the election form", () => {
  test("photos are optional, sent with the candidates that have one, and shown on every row once any has", async ({ page, api, signIn }) => {
    await servePhotos(page);
    acceptUploads(api, "photos", ["p1"]);
    api.json("POST", "elections/create", makeElection(), 201);
    api.json("GET", "elections/results", openResults());
    await signIn();
    await page.goto("/create-election");
    await electionNameInput(page).fill("Board election");
    await page.getByRole("button", { name: "Add candidate" }).click();
    const dialog = candidateDialog(page);
    await dialog.getByLabel("Name").fill("Alice");
    await dialog.locator("input[type=file]").setInputFiles(await stripedPhoto(page, 60, 90));
    await expect(photoIn(dialog, "p1")).toBeVisible();
    await dialog.getByRole("button", { name: "Add another" }).click();
    // The next candidate starts without the last one's photo.
    await expect(dialog.locator("img")).toHaveCount(0);
    await dialog.getByLabel("Name").fill("Bob");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();

    const rows = page.getByRole("list", { name: "Candidates" }).getByRole("listitem");
    await expect(photoIn(rows.nth(0), "p1")).toBeVisible();
    await expect(rows.nth(1).getByText("B", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Create election", exact: true }).click();
    await expect.poll(() => api.calls("POST", "elections/create").length).toBe(1);
    expect(api.calls("POST", "elections/create")[0].postDataJSON().candidates).toEqual([
      { name: "Alice", description: null, photoId: "p1" },
      { name: "Bob", description: null },
    ]);
  });

  test("a candidate can't be saved while their photo is still uploading", async ({ page, api, signIn }) => {
    await servePhotos(page);
    let finish = () => {};
    const held = new Promise<void>((resolve) => { finish = resolve; });
    api.on("POST", "photos", async (route) => {
      await held;
      await route.fulfill({ status: 201, json: { id: "p1" } });
    });
    await signIn();
    await page.goto("/create-election");
    await page.getByRole("button", { name: "Add candidate" }).click();
    const dialog = candidateDialog(page);
    await dialog.getByLabel("Name").fill("Alice");
    await dialog.locator("input[type=file]").setInputFiles(await stripedPhoto(page, 60, 60));
    await expect(dialog.getByRole("status", { name: "Saving photo" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
    await dialog.getByLabel("Name").press("Enter");
    await expect(dialog).toBeVisible();
    finish();
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(photoIn(page.getByRole("list", { name: "Candidates" }), "p1")).toBeVisible();
  });

  test("editing keeps photos that aren't touched and can remove one", async ({ page, api, signIn }) => {
    await servePhotos(page);
    const election = makeElection({ administrators: [CURRENT_USER.id], candidates: [{ ...ALICE, photoId: "pa" }, { ...BOB, photoId: "pb" }] });
    api.json("GET", "elections/e1", election);
    api.json("POST", "elections/edit", election);
    api.json("GET", "elections/results", openResults());
    await signIn();
    await page.goto("/edit-election?electionId=e1");
    await page.getByRole("button", { name: "Edit Bob" }).click();
    const dialog = candidateDialog(page, "Edit candidate");
    await expect(photoIn(dialog, "pb")).toBeVisible();
    await dialog.getByRole("button", { name: "Remove photo" }).click();
    await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect.poll(() => api.calls("POST", "elections/edit").length).toBe(1);
    expect(api.calls("POST", "elections/edit")[0].postDataJSON().candidates).toEqual([
      { id: "a", name: "Alice", description: null, photoId: "pa" },
      { id: "b", name: "Bob", description: null },
    ]);
  });
});

test.describe("Candidate photos for voters", () => {
  const candidates = [{ ...ALICE, photoId: "pa" }, { ...BOB, photoId: "gone" }, CARMEN];

  test("the ballot shows photos, with initials for candidates without one or whose photo is gone", async ({ page, api, signIn }) => {
    const loaded = await servePhotos(page, ["gone"]);
    api.json("GET", "elections/e1", makeElection({ candidates }));
    await signIn();
    await page.goto("/vote?electionId=e1");
    const alice = page.getByRole("button", { name: "Alice", exact: true });
    await expect(photoIn(alice, "pa")).toBeVisible();
    await expect(page.getByRole("button", { name: "Bob", exact: true }).getByText("B", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Carmen", exact: true }).getByText("C", { exact: true })).toBeVisible();
    expect(new Set(loaded)).toEqual(new Set(["pa", "gone"]));

    await alice.click();
    await expect(photoIn(page.getByRole("list", { name: "Your ranking" }), "pa")).toBeVisible();
    await page.getByRole("button", { name: "Cast Vote" }).click();
    await expect(photoIn(page.getByRole("list", { name: "Ballot to submit" }), "pa")).toBeVisible();
  });

  test("results show the winners' photos", async ({ page, api }) => {
    await servePhotos(page);
    const results = closedResults({ candidates });
    results.voteCountingResponse!.winners[0].candidate = candidates[0];
    api.json("GET", "elections/results", results);
    await page.goto("/view-results?electionId=e1");
    await expect(photoIn(page.getByRole("list", { name: "Winners" }), "pa")).toBeVisible();
    await page.getByText("Candidates (3)").click();
    await expect(photoIn(page.getByRole("listitem").filter({ hasText: "Alice" }).last(), "pa")).toBeVisible();
  });

  test("elections without photos look as they did, with no initials", async ({ page, api, signIn }) => {
    const loaded = await servePhotos(page);
    api.json("GET", "elections/e1", makeElection());
    await signIn();
    await page.goto("/vote?electionId=e1");
    await expect(page.getByRole("button", { name: "Alice", exact: true })).toHaveText("Alice");
    expect(loaded).toEqual([]);
  });
});
