// Run against the installed app, with Vite stopped.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("http://127.0.0.1:17831/overlay");
  await page.locator("img:visible").waitFor();
  await page.evaluate(() => Promise.all(Array.from(document.images, (i) => i.decode())));
  assert.deepEqual(
    await page.evaluate(() => [
      document.images.length,
      document.body.innerText,
      typeof window.__TAURI_INTERNALS__,
      getComputedStyle(document.body).backgroundColor,
    ]),
    [2, "", "undefined", "rgba(0, 0, 0, 0)"],
  );
  assert.deepEqual(errors, []);
  console.log("Overlay loaded both states without desktop APIs");
} finally {
  await browser.close();
}
