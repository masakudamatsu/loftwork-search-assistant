import { test, expect } from "@playwright/test";

test("homepage has correct title", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Loftwork.com Search Assistant");
});

test("homepage displays the LLM model", async ({ page }) => {
  await page.goto("/");

  const chatModel = process.env.NEXT_PUBLIC_CHAT_MODEL;

  if (!chatModel) {
    throw new Error(
      "NEXT_PUBLIC_CHAT_MODEL must be set in environment variables",
    );
  }

  await expect(page.getByText(chatModel)).toBeVisible();
});

test("homepage has noindex meta tag", async ({ page }) => {
  await page.goto("/");
  const metaRobots = page.locator('meta[name="robots"]');
  await expect(metaRobots).toHaveAttribute("content", "noindex, nofollow");
});
