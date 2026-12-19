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

  // 7. Verify CSV downloads on Chase list and Inbox My list
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/chase?month=2026-12&as_of=2026-12-15");
  await expect(page.locator("table tbody tr").first()).toContainText("Approve PO-4785");
  const chaseRowCount = await page.locator("table tbody tr").count();
  const [chaseDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download CSV" }).click(),
  ]);
  expect(chaseDownload.suggestedFilename()).toBe("chase_list_2026-12-15.csv");
  const chaseStream = await chaseDownload.createReadStream();
  const chaseChunks: Buffer[] = [];
  for await (const chunk of chaseStream) chaseChunks.push(Buffer.from(chunk));
  const chaseCsvLines = Buffer.concat(chaseChunks).toString("utf8").trim().split(/\r?\n/);
  expect(chaseCsvLines.length).toBe(chaseRowCount + 1);

  await page.goto("/inbox?mode=mylist&owner=Rohan+Mehta&month=2026-12&as_of=2026-12-15");
  const allStagesBtn = page.getByRole("button", { name: /^All stages \(\d+\)$/ });
  await expect(allStagesBtn).toBeVisible();
  const allStagesLabel = await allStagesBtn.innerText();
  const expectedInboxRows = Number(allStagesLabel.match(/\((\d+)\)/)?.[1] ?? "0");
  expect(expectedInboxRows).toBeGreaterThan(0);
  const [inboxDownload] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download CSV" }).click(),
  ]);
  expect(inboxDownload.suggestedFilename()).toBe("inbox_Rohan_Mehta_2026-12-15.csv");
  const inboxStream = await inboxDownload.createReadStream();
  const inboxChunks: Buffer[] = [];
  for await (const chunk of inboxStream) inboxChunks.push(Buffer.from(chunk));
  const inboxCsvLines = Buffer.concat(inboxChunks).toString("utf8").trim().split(/\r?\n/);
  expect(inboxCsvLines.length).toBe(expectedInboxRows + 1);
});

test("Month page shows 43% and the back-test accuracy line", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/?month=2026-12&as_of=2026-12-15");
  await expect(page.getByText("43%", { exact: true })).toBeVisible();
  await expect(
    page.getByText(
      /In 7 back-tests this score was within 6\.4 points of what was really built \(typically 3\.6\)/,
    ),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "back-tests" })).toHaveAttribute(
    "href",
    "/backtest?month=2026-12&as_of=2026-12-15",
  );
});

test("Drill-down from Month to Day, Order, Product, PO, and Supplier", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/?month=2026-12&as_of=2026-12-15");
  await expect(page.getByText("43%", { exact: true })).toBeVisible();

  const dayBars = page.locator(".recharts-bar-rectangle");
  await expect(dayBars.nth(72)).toBeVisible();
  await dayBars.nth(72).click({ force: true });
  await expect(page).toHaveURL(/\/day\/2026-12-22/);

  await page.getByRole("link", { name: "SO-168" }).first().click();
  await expect(page).toHaveURL(/\/orders\/SO-168/);

  await page.getByRole("link", { name: "Chimney 90cm BLDC Black" }).first().click();
  await expect(page).toHaveURL(/\/orders\/SO-168\/products\/CH-90-BB/);

  await page.getByRole("link", { name: "PO-4785" }).first().click();
  await expect(page).toHaveURL(/\/pos\/PO-4785/);

  await page.locator('a[href*="/vendors/"]').first().click();
  await expect(page).toHaveURL(/\/vendors\/V26/);
  await expect(page.getByRole("heading", { name: "Pearl River Motor Works" })).toBeVisible();
});

test("Chase list Try it on row 1 updates What-if from 43% to 48% and +₹1.2 Cr", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/chase?month=2026-12&as_of=2026-12-15");
  const row1 = page.locator("table tbody tr").first();
  await expect(row1).toContainText("Approve PO-4785");
  await row1.getByRole("button", { name: "Try it" }).click();

  await expect(page).toHaveURL(/\/whatif/);
  await expect(page.getByText("43%", { exact: true })).toBeVisible();
  await expect(page.getByText("48%", { exact: true })).toBeVisible();
  await expect(page.getByText("+₹1.2 Cr likely")).toBeVisible();
});

test("Chase list Download CSV exports expected header and 177 rows", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/chase?month=2026-12&as_of=2026-12-15");
  await expect(page.locator("table tbody tr")).toHaveCount(177);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download CSV" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("chase_list_2026-12-15.csv");
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  const lines = Buffer.concat(chunks).toString("utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/);
  expect(lines[0]).toBe(
    "Rank,Action,Owner,Role,Type,Gains (INR),Needed by,Orders affected,PO,Supplier,Parts",
  );
  expect(lines.length).toBe(178);
});

test("Inbox My list for Rohan Mehta shows rows", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/inbox?mode=mylist&owner=Rohan+Mehta&month=2026-12&as_of=2026-12-15");
  await expect(page.getByRole("button", { name: /^All stages \(\d+\)$/ })).toBeVisible();
  const firstCustomer = page.locator("div.space-y-3 section > button").first();
  await expect(firstCustomer).toBeVisible();
  await firstCustomer.click();
  await expect(page.locator("table tbody tr").first()).toBeVisible();
});

test("A1: Tab to Month first top action link and press Enter navigates to highlighted Chase list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/?month=2026-12&as_of=2026-12-15");
  await expect(page.getByText("43%", { exact: true })).toBeVisible();

  const backtestLink = page.getByRole("link", { name: "back-tests" });
  await backtestLink.waitFor({ state: "visible" });
  await backtestLink.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");

  const activeText = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? "");
  expect(activeText).toContain("Approve PO-4785");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/chase\?.*highlight=PO-4785/);
});

test("A2: Skip to main content link is first in Tab order and focus ring is visible", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/?month=2026-12&as_of=2026-12-15");
  await expect(page.getByText("43%", { exact: true })).toBeVisible();

  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return null;
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return {
      text: el.textContent?.trim(),
      href: el.getAttribute("href"),
      outlineStyle: cs.outlineStyle,
      outlineWidth: cs.outlineWidth,
      visible: rect.width > 50 && rect.height > 20 && rect.top >= 0,
    };
  });
  expect(focused?.text).toBe("Skip to main content");
  expect(focused?.href).toBe("#main-content");
  expect(focused?.visible).toBe(true);
  expect(focused?.outlineStyle).toBe("solid");
  expect(focused?.outlineWidth).toBe("2px");
});
