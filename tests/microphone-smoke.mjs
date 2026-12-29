// Run after npm run build. Replay desktop events without opening an audio device.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://panel.test/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ path: "dist" + (path === "/" ? "/index.html" : path) });
  });
  await page.addInitScript(() => {
    const listeners = new Map();
    window.emit = (event, payload) => {
      for (const [handler, name] of listeners) if (event === name) handler({ payload });
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener: (_, id) => listeners.delete(id),
    };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      transformCallback: (handler) => handler,
      async invoke(command, args) {
        if (command === "plugin:window|is_minimized") return !!window.minimized;
        if (command === "plugin:event|listen") {
          listeners.set(args.handler, args.event);
          return args.handler;
        }
        if (command === "startup_notices") return [[], false];
        if (command === "status") return ["http://localhost/overlay", null, {}];
        if (command === "library_state")
          return {
            globals: [{ id: "default", character: "cat", name: "Default", effect: null }],
            active: 0,
            presets: [
              { id: "cat", name: "Pixel", art: { idle: "cat-idle", speaking: "cat-speaking" } },
            ],
            effects: [],
            thresholds: { start: -35, stop: -42, hold: 200 },
          };
      },
    };
  });
  await page.goto("http://panel.test/");
  const tab = page.getByRole("tab", { name: "Audio", exact: true });
  const fill = tab.locator('rect[fill="var(--cyan)"]');
  const slash = tab.locator('path[stroke-width="2.3"]');
  const state = async (mode, active, muted) => {
    await page.evaluate(
      ([mode, active, muted]) =>
        window.emit("audio", {
          active,
          muted,
          settings: { mode, port: 4455 },
          inputs: [],
          status: !active ? "Stopped" : muted ? "Muted" : "Listening",
        }),
      [mode, active, muted],
    );
    await (active && !muted ? fill : slash).waitFor({ state: "attached" });
  };
  const level = async (db, y) => {
    await page.evaluate((db) => window.emit("meter", db), db);
    if (y === null) {
      assert.equal(await fill.count(), 0);
      assert.equal(await slash.count(), 1);
    } else {
      await tab.locator('rect[fill="var(--cyan)"][y="' + y + '"]').waitFor({ state: "attached" });
      assert.equal(await slash.count(), 0);
    }
  };
  await tab.waitFor();
  await state("direct", false, false);
  await level(0, null);
  await state("direct", true, false);
  await level(-30, 8.5);
  const preview = page.locator("main [data-motion]");
  const minimize = (value) =>
    page.evaluate((flag) => {
      window.minimized = flag;
      window.emit("tauri://resize", { width: 1100, height: 780 });
    }, value);
  await preview.waitFor();
  await minimize(true);
  await preview.waitFor({ state: "detached" });
  assert.equal(await page.locator("main img").count(), 0);
  await level(0, 15);
  await minimize(false);
  await preview.waitFor();
  assert.equal(await page.locator("main img").count(), 4);
  await level(0, 2);
  await page.getByRole("tab", { name: "Effects" }).click();
  await page.getByRole("tabpanel", { name: "Effects" }).waitFor();
  await level(0, 2);
  await level(-120, 15);
  await state("direct", true, true);
  await level(0, null);
  await state("obs", true, false);
  await level(-15, 5.25);
  await state("obs", true, true);
  await level(0, null);
  await state("obs", false, false);
  await level(0, null);
  assert.deepEqual(errors, []);
  console.log("Minimise, restore, microphone tab fill, mute and stopped states passed.");
} finally {
  await browser.close();
}
