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
  const stream = await fetch("http://127.0.0.1:17831/events", {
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
  const fresh = await fetch("http://127.0.0.1:17831/events", { signal: AbortSignal.timeout(3000) });
  const next = fresh.body.getReader();
  const last = JSON.parse(new TextDecoder().decode((await next.read()).value).split("data:")[1]);
  assert.deepEqual(last, first);
  await next.cancel();
  await reader.cancel();
  console.log("Preview toggle left the public stream unchanged");
} finally {
  await browser.close();
}
