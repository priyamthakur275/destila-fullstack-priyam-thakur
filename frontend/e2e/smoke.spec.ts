import { expect, test } from "@playwright/test";

test("M3 smoke flow: month -> chase -> whatif -> inbox and 1366 fit", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("43%", { exact: true })).toBeVisible();

  // First "Do these first" row links to chase list with PO-4785 highlighted
  const firstAction = page.locator("table tbody tr").first();
  await expect(firstAction).toContainText("Approve PO-4785");
  await firstAction.click();

  await expect(page).toHaveURL(/\/chase/);
  await expect(page.locator("table tbody tr").first()).toContainText("Approve PO-4785");

  // Click Try it on PO-4785 -> What-if shows 43% -> higher after value
  await page.locator("table tbody tr").first().getByRole("button", { name: "Try it" }).click();
  await expect(page).toHaveURL(/\/whatif/);
  await expect(page.getByText("43%", { exact: true })).toBeVisible();
  await expect(page.getByText("48%", { exact: true })).toBeVisible();

  // Open Inbox -> shows 518 open problems and ₹34.8 Cr
  await page.goto("/inbox");
  await expect(page.getByText("518 open problems")).toBeVisible();
  await expect(page.getByText("₹34.8 Cr at risk")).toBeVisible();

  // Verify no horizontal scroll at 1366x768
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  await expect(page.getByText("43%", { exact: true })).toBeVisible();
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(hasOverflow).toBe(false);
});
