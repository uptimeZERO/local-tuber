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

  // Decode an actual VP9 alpha plane. A transparent page alone can hide a black video background.
  await fixture.route("**/media/alpha.webm", (route) =>
    route.fulfill({
      body: readFileSync(new URL("./alpha.webm", import.meta.url)),
      contentType: "video/webm",
    }),
  );
  await update("/media/alpha.webm", null);
  const video = fixture.locator("video:visible");
  await video.waitFor({ timeout: 8000 });
  const alpha = await video.evaluate(async (el) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(el, 0, 0);
    return [ctx.getImageData(1, 1, 1, 1).data[3], ctx.getImageData(32, 32, 1, 1).data[3]];
  });
  assert.ok(alpha[0] < 5 && alpha[1] > 250, JSON.stringify(alpha));
  await fixture.waitForFunction(() => document.querySelector("video").currentTime > 0.1);
  await update("cat-idle", "cat-speaking");
  await fixture.locator("video").waitFor({ state: "detached" });
  console.log("Transparent VP9 WebM playback and replacement passed");

  const effects = JSON.parse(readFileSync(new URL("../src/effects.json", import.meta.url)));
  effects.active.push({
    kind: "shake",
    amount: { base: 20, enabled: true, influence: 20 },
    speed: { base: 100, enabled: false, influence: 20 },
    phase: 0,
  });
  effects.enter.time.base = 1800;
  effects.exit.time = { base: 500, enabled: true, influence: 100 };
  effects.exit.bounce.base = 15;
  const cycles = await fixture.evaluate(async (settings) => {
    const loop = (kind, phase, base) => ({
      kind,
      phase,
      amount: { base: 20, enabled: false, influence: 0 },
      speed: { base, enabled: kind === "breath", influence: 25 },
    });
    settings.idle = [loop("breath", 50, 100), loop("float", 0, 175)];
    const frame = () =>
      new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    window.feed.onopen();
    window.feed.onmessage({
      data: JSON.stringify({ revision: 1, speaking: false, drive: 0, effects: settings }),
    });
    await frame();
    const anim = (kind) => document.querySelector('[data-loop="' + kind + '"]').getAnimations()[0];
    const breath = anim("breath");
    const initial = breath.currentTime;
    breath.pause();
    breath.currentTime = 4200;
    window.feed.drive({ data: "100" });
    await frame();
    return [
      initial >= 1800,
      breath.currentTime === 4200,
      breath.playbackRate,
      anim("float").playbackRate,
    ];
  }, effects);
  assert.deepEqual(cycles, [true, true, 1.25, 1.75]);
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
    effects.active.push({
      kind: "brightness",
      amount: { base: 110, enabled: false, influence: 20 },
    });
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
