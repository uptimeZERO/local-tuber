// Run against the installed app, with Vite stopped.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
const overlay = "http://127.0.0.1:" + (process.env.TUBER_OVERLAY_PORT || "17831") + "/overlay";
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(overlay);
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
  // Replay public snapshots against the real build. No Tauri commands are sent.
  const fixture = await browser.newPage();
  await fixture.addInitScript(() => {
    window.EventSource = class {
      constructor() {
        window.feed = this;
      }
    };
  });
  await fixture.goto(overlay);
  const update = (idle, speaking, active = false) =>
    fixture.evaluate(
      ({ idle, speaking, active }) => {
        window.feed.onmessage({
          data: JSON.stringify({ art: { idle, speaking }, revision: 0, speaking: active }),
        });
      },
      { idle, speaking, active },
    );
  await update("cat-idle", null, true);
  const pose = fixture.locator("img:visible");
  await pose.waitFor();
  const initial = await pose.getAttribute("src");
  await update("/media/missing.png", null, true);
  await fixture.waitForFunction(() =>
    [...document.images].some((i) => i.complete && !i.naturalWidth),
  );
  assert.equal(await pose.getAttribute("src"), initial);
  await update(null, null);
  await fixture.locator("img").waitFor({ state: "detached" });
  await update("cat-idle", "cat-speaking", true);
  await fixture.waitForFunction(
    (idle) => [...document.images].some((i) => !i.hidden && i.src !== idle && i.naturalWidth),
    initial,
  );
  await fixture.evaluate(() => window.feed.onerror());
  await fixture.waitForFunction(
    (idle) => [...document.images].some((i) => !i.hidden && i.getAttribute("src") === idle),
    initial,
  );
  console.log("Missing artwork, failed replacement, transparency and reconnect fallback passed");
} finally {
  await browser.close();
}
