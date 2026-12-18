// Records the gallery stills in docs/media from the REAL game: a solo table with
// three bots on a phone-sized page, plus the shared-screen view (/tv/CODE) of the
// same room. Headless Chromium only, so no window ever opens or takes focus.
//
//   npm run build && npm run dev -- --static      # terminal 1 (port 8787)
//   QA_BASE=http://127.0.0.1:8787 node scripts/media.mjs [outDir]   # terminal 2
//
// Writes one PNG per moment per round; pick the ones you like.
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";

const BASE = (process.env.QA_BASE ?? "http://127.0.0.1:8787").replace(/\/$/, "");
const OUT = process.argv[2] ?? "docs/media/raw";
mkdirSync(OUT, { recursive: true });

const PHONE = { viewport: { width: 412, height: 839 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const TV = { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 };

function findChromium() {
  const root = join(homedir(), "Library", "Caches", "ms-playwright");
  if (!existsSync(root)) return undefined; // fall back to playwright's own lookup
  const builds = readdirSync(root).filter((n) => /^chromium-\d+$/.test(n)).sort().reverse();
  for (const b of builds) {
    const app = join(root, b, "chrome-mac-arm64", "Google Chrome for Testing.app", "Contents", "MacOS", "Google Chrome for Testing");
    if (existsSync(app)) return app;
  }
  return undefined;
}

const browser = await chromium.launch({ headless: true, executablePath: findChromium() });
const phone = await browser.newPage(PHONE);
const tv = await browser.newPage(TV);
const snap = async (page, name) => page.screenshot({ path: join(OUT, `${name}.png`) });

await phone.goto(BASE, { waitUntil: "networkidle" });
await phone.getByRole("button", { name: /play solo/i }).click();
await phone.getByRole("button", { name: /start/i }).waitFor({ state: "visible", timeout: 15000 });
const code = phone.url().split("/r/")[1]?.slice(0, 4);
await tv.goto(`${BASE}/tv/${code}`, { waitUntil: "networkidle" });
await tv.waitForTimeout(1200);
await snap(tv, "tv-lobby");
await phone.getByRole("button", { name: /start/i }).click();

const bids = [2, 3, 1, 3, 2, 4, 2, 1];
for (let n = 1; n <= 8; n += 1) {
  await phone.getByRole("button", { name: /shake the box/i }).waitFor({ state: "visible", timeout: 25000 });
  for (let s = 0; s < 2; s += 1) { await phone.getByRole("button", { name: /shake the box/i }).click(); await phone.waitForTimeout(700); }
  await snap(phone, `r${n}-phone-bid`);
  await snap(tv, `r${n}-tv-table`);
  const choice = phone.getByRole("button", { name: new RegExp(`^bid ${bids[n - 1]} ribbons?$`, "i") });
  if (await choice.isEnabled().catch(() => false)) await choice.click();
  else await phone.getByRole("button", { name: /^pass$/i }).click();
  const tear = phone.getByRole("button", { name: /rip it open/i });
  const reveal = phone.getByRole("heading", { name: /bids on this box/i });
  await Promise.race([
    tear.waitFor({ state: "visible", timeout: 25000 }),
    reveal.waitFor({ state: "visible", timeout: 25000 }),
  ]);
  if (await tear.isVisible().catch(() => false)) { await snap(phone, `r${n}-phone-tear`); await tear.click().catch(() => {}); }
  await reveal.waitFor({ state: "visible", timeout: 15000 });
  await phone.waitForTimeout(1100);
  await snap(phone, `r${n}-phone-reveal`);
  await snap(tv, `r${n}-tv-reveal`);
  if (n < 8) {
    const next = phone.getByRole("button", { name: /next box|count the shelves/i }).first();
    for (let i = 0; i < 100 && !(await next.isEnabled().catch(() => false)); i += 1) await phone.waitForTimeout(250);
    await next.click();
  }
}
await phone.getByRole("button", { name: /count the shelves/i }).click().catch(() => {});
await phone.getByRole("button", { name: /download/i }).waitFor({ state: "visible", timeout: 15000 });
await phone.waitForTimeout(2600);
await snap(phone, "end-phone");
await phone.screenshot({ path: join(OUT, "end-phone-full.png"), fullPage: true });
await phone.locator(".receipt-paper").screenshot({ path: join(OUT, "receipt.png") });
await snap(tv, "tv-end");
await browser.close();
console.log(`room ${code}: stills in ${OUT}`);
