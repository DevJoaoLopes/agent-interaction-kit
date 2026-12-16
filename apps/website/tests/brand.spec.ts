import { expect, test } from "@playwright/test";

test("landing uses the dark brand even when the browser prefers light", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");

  await expect(page.locator("html")).toHaveCSS("color-scheme", "dark");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(16, 16, 16)");
  await expect(page.locator("meta[name='theme-color']")).toHaveAttribute("content", "#101010");
});

test("landing keeps its heading and uses Inter for emphasis without loading Source Serif", async ({
  page,
}) => {
  await page.goto("/");

  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toContainText("your AI agent and UI");
  await expect(heading.locator("em")).toHaveCSS("font-family", /^Inter,/);

  const fontFamilies = await page.evaluate(() => Array.from(document.fonts, (font) => font.family));
  expect(fontFamilies.some((family) => /source serif/i.test(family))).toBe(false);
});
