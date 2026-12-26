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
    ["ArrowRight", "Audio"],
    ["ArrowLeft", "Effects"],
    ["Home", "Audio"],
    ["End", "Effects"],
  ]) {
    await page.keyboard.press(key);
    await page.getByRole("tabpanel", { name }).waitFor();
    assert.equal(await tab(name).getAttribute("aria-selected"), "true");
    assert.ok(await tab(name).evaluate((el) => el === document.activeElement));
    assert.equal(await page.getByRole("tabpanel").count(), 1);
  }
  await page.getByRole("button", { name: "Active", exact: true }).click();
  await tab("Audio").click();
  await tab("Effects").click();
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
  assert.ok(await label("Breathing phase value").isHidden());
  await heading.click();
  assert.equal(await label("Breathing phase value").inputValue(), "50");
  for (const kind of ["brightness", "opacity", "scale", "rotation", "shake", "glow"])
    await add.selectOption(kind);
  await add.waitFor({ state: "detached" });
  await byName("Remove Float").click();
  await byName("Cancel").click();
  assert.equal(await add.count(), 0);
  await byName("Remove Float").click();
  await byName("Remove").click();
  assert.equal(
    await add
      .locator("option:enabled")
      .allTextContents()
      .then((t) => t.join()),
    "Float",
  );
  await byName("Reset state").click();
  await byName("Cancel").click();
  await byName("Remove Breathing").waitFor();
  await byName("Delete effect preset").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  if (original) await label("Effect preset").selectOption(original);
  console.log("Blank preset, drawers, unique effects, phase and confirmed removal passed");
} finally {
  await browser.close();
}
