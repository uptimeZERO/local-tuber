// Run only against a disposable profile with no clients and audio stopped.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const exe = process.env.TUBER_TEST_EXE;
assert.ok(exe, "Set TUBER_TEST_EXE to the isolated test executable");
const browser = await chromium.connectOverCDP("http://127.0.0.1:19238");
const url = "http://127.0.0.1:17832/v1";
try {
  const context = browser.contexts()[0];
  const main = context.pages().find((page) => page.url() === "http://tauri.localhost/");
  await main.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = () => context.pages().find((p) => p.url().endsWith("#settings"));
  for (let i = 0; !settings() && i < 200; i++) await new Promise((r) => setTimeout(r, 100));
  const page = settings();
  assert.ok(page, "Settings did not open");
  page.setDefaultTimeout(10000);
  const button = (name) => page.getByRole("button", { name, exact: true });
  await button("Integrations").click();
  const enabled = page.getByLabel("Enable integrations");
  await page.getByText("Clients (0)", { exact: true }).waitFor();
  assert.equal(await enabled.isChecked(), false);
  await assert.rejects(fetch(url));
  const create = async (name, audio) => {
    await page.getByLabel("Client name").fill(name);
    await page.getByLabel(/Allow muting/).setChecked(audio);
    await button("Create token").click();
    await page.locator("dialog[open] #token").waitFor();
    const token = await page.getByLabel("Access token").inputValue();
    assert.equal(token.length, 64);
    await button("Done").click();
    await page.waitForFunction(() => document.querySelector("#token").value === "");
    return token;
  };
  const first = await create("First", false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const second = await create("Second", true);
  await enabled.click();
  await page.getByText(/Listening on/).waitFor();
  const headers = (token) => ({
    "Content-Type": "application/json",
    Authorization: "Bearer " + token,
  });
  const post = (body, token = first, extra = {}) =>
    fetch(url, {
      method: "POST",
      headers: { ...headers(token), ...extra },
      body: JSON.stringify(body),
    });
  const run = async (body) => {
    const response = await post(body);
    assert.equal(response.status, 200);
    return response.json();
  };
  const status = { type: "status" };
  assert.equal((await post(status, "invalid")).status, 401);
  assert.equal((await post(status, first, { Origin: "https://example.org" })).status, 403);
  assert.equal((await post({ type: "edit" })).status, 422);
  assert.equal((await post({ type: "mute", muted: true })).status, 403);
  assert.equal((await post({ type: "mute", muted: true }, second)).status, 400);
  const state = await run(status);
  assert.equal(state.audio.active, false);
  const cli = execFileSync(exe, ["--control", "status"], {
    encoding: "utf8",
    timeout: 8000,
    env: { ...process.env, LOCAL_TUBER_TOKEN: first },
  });
  assert.deepEqual(JSON.parse(cli), state);
  const list = await run({ type: "list" });
  for (const presets of Object.values(list))
    for (const preset of presets) assert.deepEqual(Object.keys(preset).sort(), ["id", "name"]);
  const target = { kind: "character", id: list.character.at(-1).id };
  const response = await fetch(url + "/events", {
    headers: headers(first),
    signal: AbortSignal.timeout(20000),
  });
  assert.equal(response.status, 200);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let received = "";
  async function until(event) {
    while (!received.includes(event)) {
      const { done, value } = await reader.read();
      assert.ok(!done);
      received += value;
    }
  }
  await run({ type: "select", target });
  await until('"type":"presets"');
  assert.equal((await run(status)).selection.character, target.id);
  const start = { type: "action", command: { type: "start", target, seconds: 1 } };
  const { key } = await run(start);
  const waiting = await run(start);
  await run({ type: "action", command: { type: "cancel", key: waiting.key } });
  await until('"type":"completed"');
  assert.ok(received.includes('"key":' + key));
  assert.equal((await run(status)).queue.length, 0);
  await run({ type: "select", target: { kind: "character", id: state.selection.character } });
  const revoke = async () => {
    await button("Revoke").first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Revoke" }).click();
  };
  await revoke();
  await page.getByText("Clients (1)", { exact: true }).waitFor();
  while (!(await reader.read()).done) {
    /* Drain events sent before revocation. */
  }
  assert.equal((await post(status)).status, 401);
  assert.equal((await post(status, second)).status, 200);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await enabled.click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByText(/Listening on/).waitFor({ state: "hidden" });
  const disabled = await post(status, second).catch(() => null);
  assert.ok(disabled === null || disabled.status === 401);
  await enabled.click();
  await page.getByText(/Listening on/).waitFor();
  assert.equal((await post(status, second)).status, 200);
  await revoke();
  await page.getByText("Clients (0)", { exact: true }).waitFor();
  await enabled.click();
  await page.getByText(/Listening on/).waitFor({ state: "hidden" });
  console.log(
    "Client permissions, CLI, selection, queue events, revocation and disable/re-enable passed",
  );
} finally {
  await browser.close();
}
