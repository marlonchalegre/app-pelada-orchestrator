import { readFileSync } from "fs";
import { test, expect } from "@playwright/test";
import { registerAndCreateOrg } from "./utils";

test.describe("Year in review and shareable card", () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(120000);
    // The soundtrack comes from outside: the suite must not depend on it.
    await page.route(/youtube(-nocookie)?\.com/, (route) => route.abort());
    const stamp = Date.now() + Math.floor(Math.random() * 1000);
    await registerAndCreateOrg(
      page,
      {
        name: `Craque ${stamp}`,
        username: `craque_${stamp}`,
        email: `craque-${stamp}@example.com`,
        password: "password123",
        position: "Striker",
      },
      `Retro Org ${stamp}`,
    );
  });

  test("should export the player card as a transparent PNG", async ({
    page,
  }) => {
    await page.goto("/profile");
    await page.getByTestId("share-card-open").click();
    const dialog = page.getByTestId("share-card-dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByText("Sem fundo", { exact: true }).click();

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      dialog.getByTestId("share-card-download").click(),
    ]);
    const png = readFileSync(await download.path());
    const cornerAlpha = await page.evaluate(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const alpha = (x: number, y: number) =>
        context.getImageData(x, y, 1, 1).data[3];
      return {
        corner: alpha(0, 0),
        center: alpha(image.width / 2, image.height / 2),
      };
    }, png.toString("base64"));
    expect(cornerAlpha).toEqual({ corner: 0, center: 255 });
  });

  test("should explain a year without games and lead back home", async ({
    page,
  }) => {
    const year = new Date().getFullYear();
    await page.goto(`/year-review/${year}`);
    await expect(
      page.getByRole("heading", { name: `${year} ficou sem jogos por aqui` }),
    ).toBeVisible();
    await page.locator('[role="presentation"] a[href="/home"]').click();
    await expect(page).toHaveURL(/\/home$/);
  });
});
