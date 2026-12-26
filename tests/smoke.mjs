// Run against the installed app, with Vite stopped.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
const overlay = "http://127.0.0.1:" + (process.env.TUBER_OVERLAY_PORT || "17831") + "/overlay";
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 800 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(overlay);
  await page.locator("img:visible").first().waitFor();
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
      addEventListener(type, handler) {
        this[type] = handler;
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
    (idle) =>
      [...document.images].some(
        (i) =>
          getComputedStyle(i).visibility === "visible" &&
          i.getAttribute("src") !== idle &&
          i.naturalWidth,
      ),
    initial,
  );
  await fixture.evaluate(() => window.feed.onerror());
  await fixture.waitForFunction(
    (idle) =>
      [...document.images].some(
        (i) => getComputedStyle(i).visibility === "visible" && i.getAttribute("src") === idle,
      ),
    initial,
  );
  console.log("Missing artwork, failed replacement, transparency and reconnect fallback passed");

  const effects = JSON.parse(readFileSync(new URL("../src/effects.json", import.meta.url)));
  effects.active.shake = { base: 20, enabled: true, influence: 20 };
  effects.enter.time.base = 1800;
  effects.exit.time = { base: 500, enabled: true, influence: 100 };
  effects.exit.bounce.base = 15;
  const result = await fixture.evaluate(async (effects) => {
    const animations = [];
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) {
      const animation = animate.apply(this, args);
      animations.push(animation);
      return animation;
    };
    const frame = () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    async function send(revision, speaking, drive = 0) {
      window.feed.onmessage({ data: JSON.stringify({ revision, speaking, drive, effects }) });
      await frame();
    }
    window.feed.onopen();
    await send(1, false);
    const media = [...document.images];
    await send(2, true, 50);
    await send(2, true, 50);
    effects.active.brightness.base = 110;
    await send(3, true, 50);
    const avatar = document.querySelector('[role="img"]');
    const shake = () => Number.parseFloat(avatar.style.getPropertyValue("--shake")).toFixed(2);
    const half = shake();
    window.feed.drive({ data: "100" });
    const full = shake();
    window.feed.drive({ data: "0" });
    await send(4, false);
    const cancelled = animations[0]?.playState;
    window.feed.onerror();
    await frame();
    window.feed.onopen();
    await send(5, true);
    effects.exit.duration.base = 2000;
    effects.exit.bounce.base = 0;
    await send(6, false);
    effects.motion = false;
    await send(7, false);
    const stopped = avatar.getAnimations({ subtree: true }).length === 0;
    await send(8, true);
    return {
      half,
      full,
      cancelled,
      times: animations.map((a) => a.effect.getTiming().duration),
      mounted: media.length === 2 && media.every((node, i) => node === document.images[i]),
      stopped,
      running: avatar.getAnimations({ subtree: true }).length,
    };
  }, effects);
  assert.deepEqual(result, {
    half: "1.05",
    full: "1.40",
    cancelled: "idle",
    times: [1800, 600],
    mounted: true,
    stopped: true,
    running: 0,
  });
  console.log(
    "Mic response, uninterrupted media, transition cancellation, reconnect and motion controls passed",
  );
} finally {
  await browser.close();
}
