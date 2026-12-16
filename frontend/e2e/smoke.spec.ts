import { expect, test } from "@playwright/test";

test("M3B checks: Month fits 1080p, What-if empty & Try it, Inbox, 1366 fit, and >=14px text", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });

  // 1. Month screen fits within 1920x1080 with no vertical scroll, 3 actions, clean subline
  await page.goto("/");
  await expect(page.getByText("43%", { exact: true })).toBeVisible();
  await expect(page.locator("table tbody tr")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "View full chase list" })).toBeVisible();
  const scrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(scrollHeight).toBeLessThanOrEqual(1080);

  // 2. What-if empty state shows guidance rather than 43% -> 43%
  await page.goto("/whatif");
  await expect(
    page.getByText("Pick a delivery and a date, then press Add to see what it changes."),
  ).toBeVisible();

  // 3. Chase -> Try it on row 1 (PO-4785) -> What-if shows 43% -> 48% and +₹1.2 Cr likely
  await page.goto("/chase");
  const row1 = page.locator("table tbody tr").first();
  await expect(row1).toContainText("Approve PO-4785");
  await row1.getByRole("button", { name: "Try it" }).click();

  await expect(page).toHaveURL(/\/whatif/);
  await expect(page.getByText("43%", { exact: true })).toBeVisible();
  await expect(page.getByText("48%", { exact: true })).toBeVisible();
  await expect(page.getByText("+₹1.2 Cr likely")).toBeVisible();

  // 4. Inbox overview shows 518 open problems and ₹34.8 Cr
  await page.goto("/inbox");
  await expect(page.getByText("518 open problems")).toBeVisible();
  await expect(page.getByText("₹34.8 Cr at risk")).toBeVisible();

  // 4b. Orders Behind plan is amber, Inbox My list captions, Data D5 & Product wording
  await page.goto("/orders");
  const behindBadge = page.locator("span", { hasText: "10 of 17 lines behind plan" }).first();
  await expect(behindBadge).toBeVisible();
  const behindColor = await behindBadge.evaluate((el) => getComputedStyle(el).color);
  expect(behindColor).toBe("rgb(180, 83, 9)"); // #b45309 amber

  await page.goto("/inbox?mode=mylist&owner=Rohan+Mehta");
  await expect(
    page.getByText("Every item you own. An order can also appear on other people's lists."),
  ).toBeVisible();
  await expect(page.getByText(/Values overlap across suppliers\./)).toBeVisible();

  await page.goto("/orders/SO-144/products/HB-4B-GB?month=2026-11&as_of=2026-11-01");
  await expect(page.getByText(/so it arrives before month end/)).toBeVisible();

  // 4c. PO -> Supplier drill-down from product page
  await page.getByRole("link", { name: "PO-4490" }).click();
  await expect(page).toHaveURL(/\/pos\/PO-4490/);
  await expect(page.getByText("Anatolia Burner Systems")).toBeVisible();
  await expect(page.getByText(/Import/)).toBeVisible();
  await expect(page.getByText(/1 open PO/)).toBeVisible();

  await page.getByRole("link", { name: "Anatolia Burner Systems" }).click();
  await expect(page).toHaveURL(/\/vendors\/V30/);
  await expect(page.getByRole("heading", { name: "Anatolia Burner Systems" })).toBeVisible();
  await expect(page.getByText("Open purchase orders")).toBeVisible();
  await expect(page.getByRole("link", { name: "PO-4780" })).toBeVisible();

  await page.goto("/data");
  await expect(page.getByText(/1 Nov → 26 Oct/)).toBeVisible();

  // 5. Enforce computed font-size >= 14px on every visible text node across /, /chase, /inbox, /data
  for (const route of ["/", "/chase", "/inbox", "/data"]) {
    await page.goto(route);
    await page.waitForTimeout(400);
    const offenders = await page.evaluate(() => {
      const bad: { text: string; fontSize: number; tag: string }[] = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node: Node | null;
      while ((node = walker.nextNode())) {
        const txt = (node.textContent || "").trim();
        if (!txt) continue;
        const el = node.parentElement;
        if (!el) continue;
        // Ignore Recharts SVG tick labels if inside SVG
        if (el.closest("svg.recharts-surface") && el.tagName.toLowerCase() === "tspan") {
          continue;
        }
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
          continue;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;
        const fs = parseFloat(style.fontSize);
        if (fs < 13.9) {
          bad.push({ text: txt.slice(0, 60), fontSize: fs, tag: el.tagName });
        }
      }
      return bad;
    });
    expect(offenders, `Font-size < 14px offenders on ${route}: ${JSON.stringify(offenders)}`).toEqual(
      [],
    );
  }

  // 6. Verify no horizontal scroll at 1366x768
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/");
  await expect(page.getByText("43%", { exact: true })).toBeVisible();
  const hasOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(hasOverflow).toBe(false);
});
