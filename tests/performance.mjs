// Disposable Windows release profile only. See performance test instructions.
import { chromium } from "playwright-core";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";
import { performance as clock } from "node:perf_hooks";

const exe = process.env.TUBER_TEST_EXE;
const input = process.env.TUBER_TEST_INPUT;
assert.ok(exe && process.env.TUBER_OVERLAY_PORT === "17865");
const baselineOnly = process.argv.includes("--baseline");
assert.ok(input || baselineOnly, "Provide a dedicated test input or pass --baseline");
const desktop = await chromium.connectOverCDP("http://127.0.0.1:19238");
const ctx = desktop.contexts()[0];
const panel = ctx.pages().find((p) => p.url() === "http://tauri.localhost/");
const invoke = (name, args) =>
  panel.evaluate(([n, a]) => window.__TAURI_INTERNALS__.invoke(n, a), [name, args]);
const audio = (action) => invoke("audio_action", { action });
const state = () => invoke("audio_state");
const origin = "http://127.0.0.1:17865";
const api = "http://127.0.0.1:17832/v1";
const ctrl = new AbortController();
const readers = [];
let edge, monitor, owned, started, animated;

async function enableLoops() {
  const view = await invoke("library_state");
  const { character, id, effect } = view.globals[view.active];
  assert.equal(effect, null);
  const settings = JSON.parse(readFileSync(new URL("../src/effects.json", import.meta.url)));
  const loop = (kind) => ({
    kind,
    phase: 0,
    amount: { base: 30, enabled: true, influence: 20 },
    speed: { base: 100, enabled: false, influence: 20 },
  });
  settings.idle.push(loop("breath"));
  settings.active.push(loop("float"));
  const updated = await invoke("edit_preset", {
    active: character,
    global: id,
    effect,
    edit: { type: "effects", settings },
  });
  animated = { active: character, global: id, effect: updated.globals[updated.active].effect };
  assert.ok(animated.effect);
}

async function access(change) {
  let settings = ctx.pages().find((p) => p.url().endsWith("#settings"));
  if (!settings) {
    const opened = ctx.waitForEvent("page", { timeout: 8000 });
    await invoke("open_settings");
    settings = await opened;
  }
  await settings.locator("footer").waitFor({ timeout: 8000 });
  return settings.evaluate(
    (c) => window.__TAURI_INTERNALS__.invoke("integrations", { change: c }),
    change,
  );
}
function stats(series) {
  series.sort((a, b) => a - b);
  assert.ok(series.length, "No samples delivered");
  const p = (n) => +series[Math.floor(n * series.length)].toFixed(3);
  return { count: series.length, median: p(0.5), p95: p(0.95), max: p(0.999999) };
}
try {
  assert.equal(await invoke("plugin:app|identifier"), "app.localtuber.qa065");
  const config = await access({ type: "read" });
  assert.equal(config.executable, exe);
  assert.equal(config.enabled, false);
  assert.equal(config.clients.length, 0);
  const initialState = await state();
  assert.equal(initialState.active, false);
  assert.equal(initialState.settings.enabled, false);
  assert.equal(initialState.settings.mode, "direct");
  assert.equal(initialState.settings.mute, false);
  const library = await invoke("library_state");
  assert.equal(library.globals[library.active].effect, null);
  assert.equal(await panel.getByLabel("Overlay URL").inputValue(), origin + "/overlay");
  const matches = initialState.inputs.filter((i) => i.name === input);
  if (!baselineOnly) assert.equal(matches.length, 1);
  await assert.rejects(fetch(api));
  const { token, clients } = await access({ type: "add", name: "Performance test", audio: false });
  owned = clients[0].id;
  const headers = { Authorization: "Bearer " + token, "Content-Type": "application/json" };
  const post = async (body) => {
    const r = await fetch(api, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(r.status, 200);
    return r.json();
  };
  const action = (command) => post({ type: "action", command });
  const clear = () => action({ type: "clear" });
  monitor = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      fileURLToPath(new URL("./performance-sampler.ps1", import.meta.url)),
    ],
    { windowsHide: true, stdio: ["pipe", "pipe", "inherit"] },
  );
  const stream = createInterface({ input: monitor.stdout })[Symbol.asyncIterator]();
  async function sample(memory = true) {
    monitor.stdin.write(memory ? "memory\n" : "cpu\n");
    const row = JSON.parse((await stream.next()).value);
    assert.ok(row[3] >= 4);
    return row;
  }
  const report = (label, a, b, extra = {}) =>
    console.log(
      JSON.stringify({
        label,
        seconds: +(b[0] - a[0]).toFixed(2),
        cpu: +((100 * (b[1] - a[1])) / (b[0] - a[0])).toFixed(2),
        privateMiB: b[2] < 0 ? undefined : +b[2].toFixed(1),
        processes: b[3],
        ...extra,
      }),
    );
  await sample();
  await sleep(2500);
  const off = await sample();
  await sleep(10000);
  report("off", off, await sample());
  await access({ type: "enable", enabled: true });
  const target = { kind: "character", id: (await post({ type: "list" })).character[0].id };
  await sleep(2000);
  const idle = await sample();
  await sleep(10000);
  report("idle", idle, await sample());
  const counts = [0, 0, 0];
  let failed = false;
  for (let i = 0; i < 3; i++) {
    const r = await fetch(api + "/events", { headers, signal: ctrl.signal });
    assert.ok(r.ok);
    readers.push(
      (async () => {
        try {
          for await (const chunk of r.body) counts[i] += chunk.length;
        } catch {
          // Abort is expected only during cleanup.
        }
        if (!ctrl.signal.aborted) failed = true;
      })(),
    );
  }
  async function burst(groups, size) {
    const times = [];
    const before = await sample(false);
    for (let n = 0; n < groups; n++) {
      for (let i = 0; i < size; i++) {
        const t = clock.now();
        await action({ type: "start", target, seconds: 10 });
        times.push(clock.now() - t);
      }
      await clear();
    }
    report("burst", before, await sample(false), stats(times));
    assert.deepEqual((await post({ type: "status" })).queue, []);
  }
  for (let j = 0; j < 4; j++) {
    await burst(10, 100);
    await sleep(5000);
    const recovery = await sample();
    assert.ok(!failed && counts.every((n) => n > 0));
    console.log(JSON.stringify({ label: "recovery", privateMiB: +recovery[2].toFixed(1) }));
  }
  if (!baselineOnly) {
    edge = await chromium.launch({ channel: "msedge" });
    const pages = [];
    const errors = [];
    for (let i = 0; i < 2; i++) {
      const page = await edge.newPage({ viewport: { width: 800, height: 800 } });
      page.on("pageerror", (e) => errors.push(e.message));
      page.setDefaultTimeout(8000);
      await page.goto(origin + "/overlay");
      await page.locator("img:visible").first().waitFor();
      pages.push(page);
    }
    await panel.evaluate(async () => {
      const api = window.__TAURI_INTERNALS__;
      window.intervals = [];
      let last;
      const handler = api.transformCallback(() => {
        const now = performance.now();
        if (last) window.intervals.push(now - last);
        last = now;
      });
      await api.invoke("plugin:event|listen", { event: "meter", target: { kind: "Any" }, handler });
    });
    await audio({ type: "select", input: matches[0] });
    await panel.waitForFunction(
      async (id) => (await window.__TAURI_INTERNALS__.invoke("audio_state")).settings.mic === id,
      matches[0].id,
      { timeout: 5000 },
    );
    assert.equal((await state()).settings.mic, matches[0].id);
    started = true;
    await audio({ type: "start", remember: false, port: 4455, password: null });
    await sleep(1000);
    assert.ok((await state()).active);
    const begin = clock.now();
    let prev = await sample();
    const base = prev;
    const intervals = () => panel.evaluate(() => window.intervals.splice(0));
    await intervals();
    for (let j = 1; j <= 60; j++) {
      if (j === 13) await enableLoops();
      if (j % 2 === 0) {
        const page = pages[(j / 2) % 2];
        await page.reload();
        await page.locator("img:visible").first().waitFor();
      }
      await sleep(Math.max(0, begin + j * 30000 - 4000 - clock.now()));
      const quiet = stats(await intervals());
      const initial = counts.slice();
      await burst(4, 60);
      await sleep(Math.max(0, begin + j * 30000 - clock.now()));
      const busy = stats(await intervals());
      const now = await sample();
      report("sample", prev, now, { j, quiet, busy });
      prev = now;
      assert.ok(!failed && counts.every((n, i) => n > initial[i]));
      assert.ok((await state()).active);
      assert.deepEqual(errors, []);
      for (const page of pages) {
        assert.ok(await page.locator("img:visible").first().isVisible());
        if (animated)
          assert.ok(
            await page.evaluate(() =>
              document
                .getAnimations()
                .some(
                  (a) => a.playState === "running" && a.effect.getTiming().iterations === Infinity,
                ),
            ),
          );
      }
    }
    report("session", base, prev);
  }
} finally {
  monitor?.stdin.end();
  ctrl.abort();
  await Promise.allSettled(readers);
  if (started) {
    await audio({ type: "stop" });
    await panel.waitForFunction(
      async () => !(await window.__TAURI_INTERNALS__.invoke("audio_state")).active,
      undefined,
      { timeout: 5000 },
    );
  }
  await edge?.close();
  if (animated?.effect)
    await invoke("edit_preset", { ...animated, edit: { type: "deleteEffect" } });
  if (owned) {
    const config = await access({ type: "enable", enabled: false });
    for (const c of config.clients) if (c.id === owned) await access({ type: "revoke", id: c.id });
  }
  await desktop.close();
}
