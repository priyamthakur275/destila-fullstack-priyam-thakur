// Records a silent 1920x1080 25 fps Playwright walkthrough of the app and writes walkthrough_timeline.json.
// Requires the stack running at http://localhost:8080 and ffmpeg installed on PATH.
// Run: node scripts/record_walkthrough.mjs
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("../frontend/node_modules/playwright");

const BASE_URL = process.env.WALKTHROUGH_URL || "http://localhost:8080";
const OUT_DIR =
  process.env.WALKTHROUGH_OUT_DIR ||
  path.join(process.env.HOME || "", "Downloads", "Destila_FullStack_PriyamThakur_20261219");
const OUT_MP4 = path.join(OUT_DIR, "06_video_silent_new.mp4");
const OUT_TIMELINE = path.join(OUT_DIR, "walkthrough_timeline.json");
const SCALE = Number(process.env.WALKTHROUGH_SCALE || "1");
const TMP_VIDEO_DIR = fs.mkdtempSync("/tmp/destila_walkthrough_");

async function moveMouse(page, x, y, steps = 28) {
  const tx = Math.max(8, Math.min(1912, x));
  const ty = Math.max(8, Math.min(1072, y));
  await page.mouse.move(tx, ty, { steps: SCALE < 0.2 ? 2 : steps });
}

async function hoverLocator(page, locator, pauseMs = 600, steps = 26) {
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  if (!box) throw new Error("Missing bounding box for locator");
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await moveMouse(page, cx, cy, steps);
  const scaledPause = Math.round(pauseMs * SCALE);
  if (scaledPause > 0) await page.waitForTimeout(scaledPause);
  return box;
}

async function slowClick(page, locator, { force = false, prePause = 450 } = {}) {
  await hoverLocator(page, locator, prePause, 26);
  await locator.click({ force });
}

async function smoothScroll(page, toY, durationMs = 4000) {
  const startY = await page.evaluate(() => window.scrollY);
  const scaledDuration = Math.max(200, Math.round(durationMs * SCALE));
  const steps = Math.max(6, Math.floor(scaledDuration / 60));
  const stepMs = scaledDuration / steps;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const y = Math.round(startY + (toY - startY) * eased);
    await page.evaluate((scrollY) => window.scrollTo(0, scrollY), y);
    await page.waitForTimeout(stepMs);
  }
}

async function waitMs(page, ms) {
  await page.waitForTimeout(Math.max(50, Math.round(ms * SCALE)));
}

async function holdUntil(startMs, targetSec) {
  const remaining = startMs + targetSec * 1000 * SCALE - Date.now();
  if (remaining > 50) {
    await new Promise((r) => setTimeout(r, remaining));
  }
}

async function holdMinMs(sinceMs, minMs) {
  const remaining = sinceMs + minMs * SCALE - Date.now();
  if (remaining > 50) {
    await new Promise((r) => setTimeout(r, remaining));
  }
}

function relSec(startMs) {
  return Number(((Date.now() - startMs) / 1000).toFixed(2));
}

async function installCursorOverlay(context) {
  await context.addInitScript(() => {
    const ensureCursor = () => {
      if (document.getElementById("wt-cursor")) return;
      const el = document.createElement("div");
      el.id = "wt-cursor";
      el.style.position = "fixed";
      el.style.left = "960px";
      el.style.top = "540px";
      el.style.width = "20px";
      el.style.height = "20px";
      el.style.marginLeft = "-10px";
      el.style.marginTop = "-10px";
      el.style.borderRadius = "9999px";
      el.style.background = "rgba(29, 78, 216, 0.25)";
      el.style.border = "2.5px solid #1d4ed8";
      el.style.boxShadow = "0 0 0 2px rgba(255,255,255,0.9)";
      el.style.pointerEvents = "none";
      el.style.zIndex = "2147483647";
      el.style.transition = "transform 100ms ease, background 100ms ease";
      document.documentElement.appendChild(el);

      window.addEventListener(
        "mousemove",
        (e) => {
          el.style.left = `${e.clientX}px`;
          el.style.top = `${e.clientY}px`;
        },
        { passive: true },
      );
      window.addEventListener(
        "mousedown",
        () => {
          el.style.transform = "scale(1.45)";
          el.style.background = "rgba(29, 78, 216, 0.5)";
        },
        { passive: true },
      );
      window.addEventListener(
        "mouseup",
        () => {
          el.style.transform = "scale(1)";
          el.style.background = "rgba(29, 78, 216, 0.25)";
        },
        { passive: true },
      );
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", ensureCursor);
    } else {
      ensureCursor();
    }
    const obs = new MutationObserver(() => ensureCursor());
    obs.observe(document.documentElement, { childList: true });
  });
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const timeline = [];

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    recordVideo: {
      dir: TMP_VIDEO_DIR,
      size: { width: 1920, height: 1080 },
    },
  });

  await installCursorOverlay(context);
  const page = await context.newPage();
  const video = page.video();
  const startMs = Date.now();

  try {
    // 1. Month headline + back-test accuracy line (wait until visible, hold ~6s)
    let stepStart = relSec(startMs);
    await page.goto(`${BASE_URL}/?month=2026-12&as_of=2026-12-15`, {
      waitUntil: "networkidle",
    });
    await page.waitForSelector("text=43%", { timeout: 20000 });
    const accuracyLine = page.locator('p:has-text("back-tests this score was within")').first();
    await accuracyLine.waitFor({ state: "visible", timeout: 25000 });
    await waitMs(page, 600);

    await hoverLocator(page, page.locator("text=43%").first(), 3000);
    await hoverLocator(page, accuracyLine, 6000);
    await hoverLocator(page, page.locator("text=Built so far").first(), 2500);
    await hoverLocator(page, page.locator("text=Likely still to build").first(), 2500);
    await hoverLocator(page, page.locator("text=At risk").first(), 2500);
    await holdUntil(startMs, 26);
    timeline.push({
      step: "Month headline and back-test accuracy line",
      url: page.url(),
      start_s: stepStart,
      end_s: relSec(startMs),
      action: "Wait for 43% and back-test accuracy line; hover headline, hold ~6s on back-test line, hover KPI tiles",
    });

    // 2. Month: Why it is at risk & Plan by day chart
    stepStart = relSec(startMs);
    await hoverLocator(page, page.locator("text=Waiting on supply").first(), 4000);
    await hoverLocator(page, page.locator("text=No PO yet").first(), 4000);
    const dayBars = page.locator(".recharts-bar-rectangle");
    const barCount = await dayBars.count();
    if (barCount < 75) {
      throw new Error(`Expected >= 75 bar rectangles on Month chart, found ${barCount}`);
    }
    const sampleIndices = [56, 60, 64, 68, 72];
    for (const idx of sampleIndices) {
      await hoverLocator(page, dayBars.nth(idx), 2800, 22);
    }
    await holdUntil(startMs, 57);
    timeline.push({
      step: "Month at-risk breakdown and Plan by day chart",
      url: page.url(),
      start_s: stepStart,
      end_s: relSec(startMs),
      action: "Hover Waiting on supply and No PO yet bars; hover 5 day bars across Plan by day chart; click Tue 22 Dec bar",
    });

    // 3. Day page (>= 12s open)
    await slowClick(page, dayBars.nth(72), { force: true, prePause: 450 });
    await page.waitForURL(/\/day\/2026-12-22/, { timeout: 15000 });
    await page.waitForSelector('a:has-text("SO-168")', { timeout: 15000 });
    const dayArriveMs = Date.now();
    stepStart = relSec(startMs);
    await hoverLocator(page, page.locator('a:has-text("SO-168")').first(), 7500);
    await holdMinMs(dayArriveMs, 13000);
    timeline.push({
      step: "Day drill-down",
      url: page.url(),
      start_s: stepStart,
      end_s: relSec(startMs),
      action: "Wait for SO-168 on day page, hover SO-168 link, hold >=13s, click SO-168",
    });

    // 4. Order page (>= 12s open)
    await slowClick(page, page.locator('a:has-text("SO-168")').first());
    await page.waitForURL(/\/orders\/SO-168/, { timeout: 15000 });
    await page.waitForSelector('a:has-text("Chimney 90cm BLDC Black")', { timeout: 15000 });
    const orderArriveMs = Date.now();
    stepStart = relSec(startMs);
    await hoverLocator(page, page.locator('a:has-text("Chimney 90cm BLDC Black")').first(), 7500);
    await holdMinMs(orderArriveMs, 13000);
    timeline.push({
      step: "Order drill-down",
      url: page.url(),
      start_s: stepStart,
      end_s: relSec(startMs),
      action: "Wait for product list on SO-168, hover Chimney 90cm BLDC Black, hold >=13s, click product",
    });

    // 5. Product & parts page (>= 12s open)
    await slowClick(page, page.locator('a:has-text("Chimney 90cm BLDC Black")').first());
    await page.waitForURL(/\/orders\/SO-168\/products\/CH-90-BB/, { timeout: 15000 });
    await page.waitForSelector('a:has-text("PO-4785")', { timeout: 15000 });
    const prodArriveMs = Date.now();
    stepStart = relSec(startMs);
    await hoverLocator(page, page.locator('a:has-text("PO-4785")').first(), 7500);
    await holdMinMs(prodArriveMs, 13000);
    timeline.push({
      step: "Product parts drill-down",
      url: page.url(),
      start_s: stepStart,
      end_s: relSec(startMs),
      action: "Wait for parts table, hover PO-4785 link, hold >=13s, click PO-4785",
    });

    // 6. Purchase Order page (>= 12s open)
    await slowClick(page, page.locator('a:has-text("PO-4785")').first());
    await page.waitForURL(/\/pos\/PO-4785/, { timeout: 15000 });
    await page.waitForSelector('a[href*="/vendors/"]', { timeout: 15000 });
    const poArriveMs = Date.now();
    stepStart = relSec(startMs);
    await hoverLocator(page, page.locator('a[href*="/vendors/"]').first(), 7500);
    await holdMinMs(poArriveMs, 13000);
    timeline.push({
      step: "Purchase Order drill-down",
      url: page.url(),
      start_s: stepStart,
      end_s: relSec(startMs),
      action: "Wait for PO details, hover supplier link, hold >=13s, click supplier",
    });

    // 7. Supplier page (>= 12s open)
    await slowClick(page, page.locator('a[href*="/vendors/"]').first());
    await page.waitForURL(/\/vendors\//, { timeout: 15000 });
    await page.waitForSelector("text=Open POs", { timeout: 15000 });
    const vendorArriveMs = Date.now();
    stepStart = relSec(startMs);
    await hoverLocator(page, page.locator("text=Open POs").first(), 6500);
    await holdMinMs(vendorArriveMs, 13000);
    timeline.push({
      step: "Supplier drill-down",
      url: page.url(),
      start_s: stepStart,
      end_s: relSec(startMs),
      action: "Wait for supplier track record and Open POs, hover Open POs, hold >=13s, click Chase list nav",
    });

    // 8. Chase list (>= 12s open)
    await slowClick(page, page.locator('header nav a:has-text("Chase list")').first());
    await page.waitForURL(/\/chase/, { timeout: 15000 });
    await page.waitForSelector("text=Approve PO-4785", { timeout: 15000 });
    const chaseArriveMs = Date.now();
    stepStart = relSec(startMs);
    await hoverLocator(page, page.locator("text=Approve PO-4785").first(), 9000);
    await holdMinMs(chaseArriveMs, 14500);
    timeline.push({
      step: "Chase list",
      url: page.url(),
      start_s: stepStart,
      end_s: relSec(startMs),
      action: "Wait for Approve PO-4785 row 1, hover row 1, hold >=14.5s, click Try it",
    });

    // 9. What-if simulator via Try it on PO-4785 (>= 12s open)
    await slowClick(page, page.locator('button:has-text("Try it")').first());
    await page.waitForURL(/\/whatif/, { timeout: 15000 });
    await page.waitForSelector("text=48%", { timeout: 20000 });
    const whatifArriveMs = Date.now();
    stepStart = relSec(startMs);
    await hoverLocator(page, page.locator("text=48%").first(), 6500);
    await hoverLocator(page, page.locator("text=+₹1.2 Cr likely").first(), 6000);
    await holdMinMs(whatifArriveMs, 16500);
    timeline.push({
      step: "What-if simulator (PO-4785 Try it)",
      url: page.url(),
      start_s: stepStart,
      end_s: relSec(startMs),
      action: "Wait for 43% -> 48% and +Rs 1.2 Cr likely, hover result cards, hold >=16.5s, click Month nav",
    });

    // 10. Back to Month for "how the score is built" (>= 12s open)
    await slowClick(page, page.locator('header nav a:has-text("Month")').first());
    await page.waitForSelector("text=43%", { timeout: 15000 });
    await page.locator('p:has-text("back-tests this score was within")').first().waitFor({ state: "visible", timeout: 15000 });
    const month2ArriveMs = Date.now();
    stepStart = relSec(startMs);
    await waitMs(page, 2500);
    await hoverLocator(page, page.locator("text=43%").first(), 3500);
    await hoverLocator(page, page.locator("text=Why it is at risk").first(), 3500);
    await hoverLocator(page, page.locator("text=Plan by day").first(), 3500);
    await hoverLocator(page, page.locator("text=Do these first").first(), 3500);
    await smoothScroll(page, 180, 2200);
    await smoothScroll(page, 0, 2200);
    await holdMinMs(month2ArriveMs, 26000);
    timeline.push({
      step: "Month overview revisit (how the score is built)",
      url: page.url(),
      start_s: stepStart,
      end_s: relSec(startMs),
      action: "Wait for Month + back-test line, hover sections, scroll down and back up smoothly",
    });

    // 11. Back-test screen (>= 12s open)
    await slowClick(page, page.locator('header nav a:has-text("Back-test")').first());
    await page.waitForURL(/\/backtest/, { timeout: 15000 });
    await page.waitForSelector("text=On 1 Nov we said", { timeout: 15000 });
    const btArriveMs = Date.now();
    stepStart = relSec(startMs);
    await hoverLocator(page, page.locator("text=On 1 Nov we said").first(), 7500);
    await hoverLocator(page, page.locator("text=How the score got better").first(), 6000);
    const showPairsBtn = page.locator('button:has-text("Show all")').first();
    if ((await showPairsBtn.count()) > 0) {
      await slowClick(page, showPairsBtn);
      await waitMs(page, 1000);
      await smoothScroll(page, 720, 6000);
      await waitMs(page, 3500);
      await smoothScroll(page, 0, 3500);
    }
    await holdMinMs(btArriveMs, 35000);
    timeline.push({
      step: "Back-test screen",
      url: page.url(),
      start_s: stepStart,
      end_s: relSec(startMs),
      action: "Wait for 1 Nov headline, hover summary and evolution, click Show all, scroll down through table/cutoffs and back up",
    });

    // 12. Data issues screen (>= 12s open)
    await slowClick(page, page.locator('header nav a:has-text("Data issues")').first());
    await page.waitForURL(/\/data/, { timeout: 15000 });
    await page.waitForSelector("text=D1", { timeout: 15000 }).catch(async () => {
      await page.waitForSelector("text=1,797,181,034", { timeout: 15000 });
    });
    const dataArriveMs = Date.now();
    stepStart = relSec(startMs);
    await waitMs(page, 5000);
    await smoothScroll(page, 1080, 11000);
    await waitMs(page, 2500);
    await holdMinMs(dataArriveMs, 24000);
    timeline.push({
      step: "Data issues screen",
      url: page.url(),
      start_s: stepStart,
      end_s: relSec(startMs),
      action: "Wait for D1, hold at top, smooth scroll down data issues list",
    });

    // 13. Inbox (Overview + My list Rohan Mehta, >= 12s open)
    await slowClick(page, page.locator('header nav a:has-text("Inbox")').first());
    await page.waitForURL(/\/inbox/, { timeout: 15000 });
    await page.waitForSelector("text=518 open problems", { timeout: 15000 });
    const inboxArriveMs = Date.now();
    stepStart = relSec(startMs);
    await waitMs(page, 6500);

    await slowClick(page, page.locator('button:has-text("My list")').first());
    const ownerSelect = page.locator('select[aria-label="I am owner"]').first();
    await ownerSelect.waitFor({ state: "visible", timeout: 10000 });
    await hoverLocator(page, ownerSelect, 500);
    await ownerSelect.selectOption({ label: "Rohan Mehta" });
    await waitMs(page, 1500);

    const firstCustBtn = page.locator("div.space-y-3 section > button").first();
    await firstCustBtn.waitFor({ state: "visible", timeout: 10000 });
    await slowClick(page, firstCustBtn);
    await waitMs(page, 1500);
    await hoverLocator(page, page.locator("text=Call first").first(), 3500);
    await holdMinMs(inboxArriveMs, 28000);
    await holdUntil(startMs, 294);
    timeline.push({
      step: "Value Chain Inbox (Overview and My list)",
      url: page.url(),
      start_s: stepStart,
      end_s: relSec(startMs),
      action: "Hold on Overview (518 problems, Rs 34.8 Cr); click My list, select Rohan Mehta, expand first customer, hover Call first",
    });
  } finally {
    await page.close();
    await context.close();
    await browser.close();
  }

  fs.writeFileSync(OUT_TIMELINE, JSON.stringify(timeline, null, 2) + "\n", "utf8");

  const webmPath = await video.path();
  execFileSync(
    "ffmpeg",
    [
      "-y",
      "-i",
      webmPath,
      "-r",
      "25",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "23",
      "-pix_fmt",
      "yuv420p",
      "-an",
      OUT_MP4,
    ],
    { stdio: "inherit" },
  );

  fs.rmSync(TMP_VIDEO_DIR, { recursive: true, force: true });

  const probe = execFileSync(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration,size:stream=index,codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate",
      "-of",
      "default=noprint_wrappers=1",
      OUT_MP4,
    ],
    { encoding: "utf8" },
  );

  console.log(`Saved walkthrough video: ${OUT_MP4}`);
  console.log(`Saved walkthrough timeline: ${OUT_TIMELINE}`);
  console.log("FFPROBE:\n" + probe.trim());
  console.log("TIMELINE:\n" + JSON.stringify(timeline, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
