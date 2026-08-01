import { test, expect } from "@playwright/test";

test("homepage h1 uses the self-hosted Figtree font", async ({ page }) => {
  await page.goto("/");
  const h1 = page.locator("h1");
  await expect(h1).toHaveCSS("font-family", /Figtree/);
});
