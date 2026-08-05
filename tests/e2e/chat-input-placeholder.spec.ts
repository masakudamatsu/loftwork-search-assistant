import { test, expect } from "@playwright/test";

test("input placeholder switches to a follow-up prompt once a message has been sent", async ({
  page,
}) => {
  await page.goto("/");

  const searchForm = page.getByRole("search");
  const messageInput = searchForm.locator('input[type="text"]');

  await expect(messageInput).toHaveAttribute(
    "placeholder",
    "キーワードでも文章でも",
  );

  await messageInput.fill("What is the capital of France?");
  await page.getByLabel("Send message").click();

  const messageList = page.getByRole("list");
  await expect(
    messageList.getByText("What is the capital of France?"),
  ).toBeVisible();

  const activeChatInput = page
    .getByRole("search")
    .locator('input[type="text"]');
  await expect(activeChatInput).toHaveAttribute(
    "placeholder",
    "続けて質問する...",
  );
});
