// Use only with a stopped input on a dedicated test instance of Local Tuber.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const browser = await chromium.connectOverCDP("http://127.0.0.1:19238");
try {
  const page = browser
    .contexts()[0]
    .pages()
    .find((p) => p.url() === "http://tauri.localhost/");
  assert.ok(page);
  page.setDefaultTimeout(5000);
  const button = page.getByRole("button", { name: /Test speaking/ });
  await button.waitFor();
  await page.locator("#splash").waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => getComputedStyle(document.body).margin), "0px");
  if (await page.evaluate(() => matchMedia("(forced-colors: none)").matches)) {
    const caret = await page.locator("#character").evaluate((el) => {
      const style = getComputedStyle(el);
      return [style.paddingLeft, style.backgroundPositionX, style.backgroundImage !== "none"];
    });
    assert.equal(caret[2], true);
    assert.ok(caret[1].includes(caret[0]));
  }
  const layout = await page.evaluate(() => {
    const header = document.querySelector("header");
    const preview = document.querySelector("main > section > div");
    const panel = document.querySelector("aside");
    return {
      horizontal: document.documentElement.scrollWidth - innerWidth,
      vertical: document.documentElement.scrollHeight - innerHeight,
      imbalance: Math.abs(
        preview.getBoundingClientRect().left + panel.getBoundingClientRect().right - innerWidth,
      ),
      chrome: getComputedStyle(header).userSelect,
      field: getComputedStyle(document.querySelector('[aria-label="Overlay URL"]')).userSelect,
    };
  });
  assert.ok(layout.imbalance < 1 && layout.horizontal <= 1 && layout.vertical <= 1);
  assert.equal(layout.chrome, "none");
  assert.equal(layout.field, "text");
  assert.ok(
    await page
      .locator("main > section > div")
      .evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
  );
  const note = page.getByText(/PNG, GIF, WebP/);
  assert.ok(await note.evaluate((el) => el.scrollHeight <= el.clientHeight));
  const help = page.getByRole("button", { name: "Setup guide" });
  const guide = page.getByRole("region", { name: "Setup guide" });
  const stepButton = (name) => guide.getByRole("button", { name });
  if (process.env.TUBER_FRESH_PROFILE) await guide.waitFor();
  else if (!(await guide.isVisible())) await help.click();
  await guide.getByText(/Choose your artwork/).waitFor();
  const marked = (name) => page.locator('[data-guided][data-target="' + name + '"]');
  await marked("preview").waitFor();
  assert.equal(await marked("artwork").count(), 2);
  await page.getByRole("tab", { name: "Effects" }).click();
  await stepButton("Next").click();
  await page.getByRole("tabpanel", { name: "Audio" }).waitFor();
  await guide.getByText(/Connect your voice/).waitFor();
  await marked("source").waitFor();
  await marked("capture").waitFor();
  await stepButton("Next").click();
  await guide.getByText(/Tune speech detection/).waitFor();
  await stepButton("Back").click();
  await guide.getByText(/Connect your voice/).waitFor();
  await stepButton("Next").click();
  await guide.getByText(/Tune speech detection/).waitFor();
  await stepButton("Next").click();
  await guide.getByText(/Local file/).waitFor();
  await marked("copy").waitFor();
  await stepButton("Finish").click();
  await guide.waitFor({ state: "hidden" });
  assert.equal(await page.locator("[data-guided]").count(), 0);
  assert.ok(await help.evaluate((el) => el === document.activeElement));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await help.press("Enter");
  await guide.waitFor();
  await page.waitForFunction(() => document.activeElement === document.querySelector("#setup h2"));
  const pulses = (name) =>
    marked(name).evaluateAll((els) =>
      els.map((el) => el.getAnimations().some((a) => a.effect.getTiming().iterations === Infinity)),
    );
  assert.deepEqual(await pulses("preview"), [true]);
  assert.deepEqual(await pulses("artwork"), [true, true]);
  for (const button of await marked("artwork").all()) {
    const padding = await button.evaluate((el) => {
      const style = getComputedStyle(el);
      return [style.paddingTop, style.paddingBottom, style.paddingLeft, style.paddingRight];
    });
    assert.equal(padding[0], padding[1]);
    assert.equal(padding[2], padding[3]);
    assert.ok(padding.every((value) => parseFloat(value) > 0));
  }
  // Simulate an extra line of instructions without needing a live microphone.
  // The DOM stays aligned even when a detached settings snapshot is still moving.
  await guide
    .locator("#guide-text b")
    .last()
    .evaluate((el) => {
      el.style.lineHeight = "42px";
    });
  const snapshots = await stepButton("Next").evaluate(async (button) => {
    const names = new Set();
    const record = (event) => names.add(event.pseudoElement);
    document.addEventListener("animationstart", record);
    const deadline = performance.now() + 3000;
    button.click();
    try {
      while (performance.now() < deadline && !names.has("::view-transition-new(guide)")) {
        await new Promise(requestAnimationFrame);
      }
      return [...names];
    } finally {
      document.removeEventListener("animationstart", record);
    }
  });
  assert.ok(snapshots.includes("::view-transition-new(guide)"));
  assert.ok(!snapshots.some((name) => name.endsWith("(settings)")));
  await marked("capture").waitFor();
  assert.deepEqual(await pulses("capture"), [true]);
  await stepButton("Back").click();
  await marked("preview").waitFor();
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.deepEqual(await pulses("preview"), [false]);
  assert.deepEqual(await pulses("artwork"), [false, false]);
  assert.notEqual(await marked("preview").evaluate((el) => getComputedStyle(el).boxShadow), "none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  // Sample the exit in the same browser task before switching to reduced motion.
  const closing = await stepButton("Skip guide").evaluate(async (skip) => {
    const reveal = document.querySelector("#setup > div");
    await Promise.allSettled(reveal.getAnimations().map((a) => a.finished));
    skip.click();
    await Promise.resolve();
    return { inert: reveal.inert, animating: reveal.getAnimations().length > 0 };
  });
  assert.deepEqual(closing, { inert: true, animating: true }, "Skip guide should start the exit");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForFunction(() => document.querySelector("#setup").offsetHeight === 0);
  await help.click();
  await stepButton("Skip guide").click();
  assert.equal(await guide.count(), 0);
  await page.emulateMedia({ reducedMotion: null });
  console.log("Setup navigation, dismissal, focus and reduced motion passed");
  // Exercise the desktop close event without shutting down the shared smoke instance.
  for (const reducedMotion of ["no-preference", "reduce"]) {
    await page.emulateMedia({ reducedMotion });
    await page.evaluate(() =>
      window.__TAURI_INTERNALS__.invoke("plugin:event|emit", {
        event: "confirm-quit",
        payload: null,
      }),
    );
    const prompt = page.getByRole("dialog", { name: "Quit Local Tuber?" });
    await prompt.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Cancel");
    await page.keyboard.press("Escape");
    await prompt.waitFor({ state: "hidden" });
  }
  await page.emulateMedia({ reducedMotion: null });
  const events = "http://127.0.0.1:" + (process.env.TUBER_OVERLAY_PORT || "17831") + "/events";
  const stream = await fetch(events, {
    signal: AbortSignal.timeout(8000),
  });
  const reader = stream.body.getReader();
  const snapshot = async () =>
    JSON.parse(new TextDecoder().decode((await reader.read()).value).split("data:")[1]);
  const first = await snapshot();
  assert.equal(first.speaking, false);
  const tab = (name) => page.getByRole("tab", { name });
  await tab("Audio").focus();
  for (const [key, name] of [
    ["ArrowRight", "Effects"],
    ["ArrowRight", "Actions"],
    ["ArrowRight", "Audio"],
    ["ArrowLeft", "Actions"],
    ["ArrowLeft", "Effects"],
    ["Home", "Audio"],
    ["End", "Actions"],
    ["ArrowLeft", "Effects"],
  ]) {
    await page.keyboard.press(key);
    await page.getByRole("tabpanel", { name }).waitFor();
    assert.equal(await tab(name).getAttribute("aria-selected"), "true");
    assert.ok(await tab(name).evaluate((el) => el === document.activeElement));
    assert.equal(await page.getByRole("tabpanel").count(), 1);
    assert.equal(
      await page.getByRole("tabpanel").evaluate((el) => getComputedStyle(el).borderTopWidth),
      "0px",
    );
  }
  const backward = () => page.locator("aside[data-page]").getAttribute("data-backward");
  assert.equal(await backward(), "true");
  const explain = page.getByText("How mic influence works", { exact: true });
  await explain.click();
  await page.getByText("Half level", { exact: true }).waitFor();
  await explain.click();
  for (const name of ["Active → Idle", "Idle → Active", "Active", "Idle", "Active"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await page.getByRole("button", { name, exact: true, pressed: true }).waitFor();
  }
  await tab("Audio").click();
  await page.getByRole("tabpanel", { name: "Audio" }).waitFor();
  await tab("Effects").click();
  await page.getByRole("tabpanel", { name: "Effects" }).waitFor();
  assert.equal(await backward(), "false");
  assert.equal(
    await page.getByRole("button", { name: "Active", exact: true }).getAttribute("aria-pressed"),
    "true",
  );
  await tab("Audio").click();
  await button.click();
  await page.getByRole("img", { name: "Speaking" }).waitFor();
  await page.getByLabel("Test mic level").fill("50");
  await page.getByRole("button", { name: "Test idle" }).click();
  await page.getByRole("img", { name: "Idle" }).waitFor();
  await page.getByRole("button", { name: "Test active" }).click();
  await page.getByRole("img", { name: "Speaking" }).waitFor();
  await page.getByRole("button", { name: "End preview test" }).click();
  await page.getByRole("img", { name: "Idle" }).waitFor();
  const fresh = await fetch(events, { signal: AbortSignal.timeout(3000) });
  const next = fresh.body.getReader();
  const last = JSON.parse(new TextDecoder().decode((await next.read()).value).split("data:")[1]);
  assert.deepEqual(last, first);
  await next.cancel();
  await reader.cancel();
  console.log("Preview toggle left the public stream unchanged");

  // Exercise a disposable preset only, leaving the original selection intact.
  const byName = (name) => page.getByRole("button", { name, exact: true });
  const label = (name) => page.getByLabel(name, { exact: true });
  await tab("Effects").click();
  const original = await label("Effect preset").inputValue();
  const name = "Drawer check " + Date.now();
  await byName("New effect preset").click();
  await label("Effect preset name").fill(name);
  await byName("New").click();
  await page.waitForFunction(
    (n) =>
      document.querySelector('[aria-label="Effect preset"]').selectedOptions[0].textContent === n,
    name,
  );
  const add = label("Add effect");
  await add.selectOption("breath");
  await label("Breathing amount value").waitFor();
  assert.equal(await add.locator('option[value="breath"]').count(), 0);
  assert.equal(await label("Breathing phase mic influence").count(), 0);
  await label("Breathing phase value").fill("50");
  await label("Breathing speed mic influence").check();
  await add.selectOption("float");
  await label("Float speed value").fill("175");
  assert.equal(await page.locator("details[data-kind][open]").count(), 2);
  const heading = page.locator('details[data-kind="breath"] summary');
  await heading.click();
  await label("Breathing phase value").waitFor({ state: "hidden" });
  await heading.click();
  assert.equal(await label("Breathing phase value").inputValue(), "50");
  for (const kind of ["brightness", "opacity", "scale", "rotation", "shake", "glow"])
    await add.selectOption(kind);
  await add.waitFor({ state: "detached" });
  await byName("Remove Float").click();
  await page.locator("dialog[open]").getByRole("button", { name: "Cancel" }).click();
  assert.equal(await add.count(), 0);
  await byName("Remove Float").click();
  await page.locator("dialog[open]").getByRole("button", { name: "Remove" }).click();
  await add.waitFor();
  assert.equal(
    await add
      .locator("option:enabled")
      .allTextContents()
      .then((t) => t.join()),
    "Float",
  );
  await byName("Reset state").click();
  await page.locator("dialog[open]").getByRole("button", { name: "Cancel" }).click();
  await byName("Remove Breathing").waitFor();
  // The temporary Default preset should preserve breathing in merge mode
  // and remove it in replace mode. Inspect the actual public overlay feed.
  async function liveEffects() {
    const response = await fetch(events, { signal: AbortSignal.timeout(3000) });
    const stream = response.body.getReader();
    try {
      const { value } = await stream.read();
      return JSON.parse(new TextDecoder().decode(value).split("data:")[1]).effects;
    } finally {
      await stream.cancel();
    }
  }
  const saved = await liveEffects();
  assert.ok(saved.active.some((row) => row.kind === "breath"));
  await tab("Actions").click();
  const run = byName("Run action");
  const queueHeading = page.locator("#queue-heading");
  await queueHeading.waitFor();
  const headingTop = () =>
    queueHeading.evaluate(
      (el) =>
        el.getBoundingClientRect().top - el.parentElement.parentElement.getBoundingClientRect().top,
    );
  const emptyTop = await headingTop();
  await label("Seconds").fill("30");
  await run.click();
  await byName("Stop").waitFor();
  assert.equal(await headingTop(), emptyTop);
  assert.ok((await liveEffects()).active.some((row) => row.kind === "breath"));
  await label("Replace all effects").check();
  await run.click();
  await byName("Skip").waitFor();
  await byName("Skip").click();
  await byName("Stop").waitFor();
  assert.deepEqual((await liveEffects()).active, []);
  await page.getByRole("combobox", { name: "Preset type" }).selectOption("character");
  await page.getByRole("combobox", { name: "When busy" }).selectOption("pause");
  await label("Seconds").fill("1");
  await run.click();
  await page.getByText(/^Paused/).waitFor();
  await byName("Stop").waitFor();
  assert.deepEqual((await liveEffects()).active, []);
  await byName("Stop all").click();
  const queueRows = page.locator("#actions-panel li");
  await queueRows.first().waitFor({ state: "detached" });
  const characterTop = await headingTop();
  await page.emulateMedia({ reducedMotion: "reduce" });
  try {
    await label("Seconds").fill("60");
    await page.getByRole("combobox", { name: "When busy" }).selectOption("queue");
    await run.click();
    await run.click();
    await byName("Remove").click();
    await queueRows.nth(1).waitFor({ state: "detached" });
    assert.equal(await queueRows.count(), 1);
    await byName("Stop all").click();
    await queueRows.first().waitFor({ state: "detached" });
    assert.equal(await headingTop(), characterTop);
  } finally {
    await page.emulateMedia({ reducedMotion: null });
  }
  await page.getByText("No actions running or waiting.").waitFor();
  await label("Seconds").fill("60");
  await page.getByRole("combobox", { name: "When busy" }).selectOption("queue");
  for (let i = 0; i < 16; i++) await run.click();
  const panel = page.getByRole("tabpanel", { name: "Actions" });
  await panel.getByRole("listitem").nth(15).waitFor();
  assert.equal(await page.locator("dialog[open]").count(), 0);
  assert.equal(
    await panel.getByRole("list").evaluate((el) => el.scrollHeight > el.clientHeight),
    false,
  );
  await tab("Audio").click();
  await page.getByRole("tabpanel", { name: "Audio" }).waitFor();
  await page.getByTitle("Open action queue").click();
  await panel.waitFor();
  assert.equal(await label("Seconds").inputValue(), "60");
  assert.equal(await page.evaluate(() => document.activeElement.id), "queue-heading");
  await byName("Stop all").click();
  await page.getByText("No actions running or waiting.").waitFor();
  await tab("Effects").click();
  assert.deepEqual(await liveEffects(), saved);
  console.log("Timed actions, merging, replacement, pause, resume and restoration passed");
  await byName("Delete effect preset").click();
  const warning = page.locator("dialog[open]");
  assert.match(await warning.innerText(), /Delete effect preset/);
  assert.equal(await page.evaluate(() => document.activeElement.textContent), "Cancel");
  await page.keyboard.press("Escape");
  await warning.waitFor({ state: "detached" });
  await tab("Audio").click();
  await tab("Effects").click();
  await byName("Delete effect preset").waitFor();
  assert.equal(await warning.count(), 0);
  assert.equal(await label("Effect preset").locator("option:checked").textContent(), name);
  await byName("Delete effect preset").click();
  await warning.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  if (original) await label("Effect preset").selectOption(original);
  console.log("Blank preset, drawers, unique effects, phase and confirmed removal passed");
  // Only delete the temporary copies created by this check.
  for (const global of [true, false]) {
    const picker = label(global ? "Global preset" : "Character");
    const originalId = await picker.inputValue();
    const copy = "Temporary " + (global ? "preset " : "character ") + Date.now();
    async function action(name) {
      if (global) await label("Manage global presets").click();
      const actions = global ? page.locator("header details button") : picker.locator("../button");
      await actions.filter({ hasText: name }).click();
    }
    await action("Duplicate");
    await warning.getByRole("textbox").fill(copy);
    await warning.getByRole("button", { name: "Duplicate" }).click();
    await warning.waitFor({ state: "detached" });
    const option = picker.locator("option:checked");
    assert.equal(await option.textContent(), copy);
    await action("Delete");
    assert.ok((await warning.innerText()).includes(copy));
    assert.equal(await page.evaluate(() => document.activeElement.textContent), "Cancel");
    await warning.getByRole("button", { name: "Cancel" }).click();
    assert.equal(await option.textContent(), copy);
    await action("Delete");
    assert.ok((await warning.innerText()).includes(copy));
    await warning.getByRole("button", { name: "Delete" }).click();
    await warning.waitFor({ state: "detached" });
    assert.equal(await picker.getByRole("option", { name: copy }).count(), 0);
    await picker.selectOption(originalId);
  }
  console.log("Confirmed deletion and cancellation for temporary global and character presets");
} finally {
  await browser.close();
}
