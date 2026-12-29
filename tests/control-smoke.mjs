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
  const footer = page.locator("footer");
  await footer.getByText(/^Local Tuber v\d+\.\d+\.\d+/).waitFor();
  const project = footer.getByRole("link", { name: /Developed by uptimeZERO_/ });
  assert.equal(await project.getAttribute("href"), "https://github.com/uptimeZERO/local-tuber");
  const scale = page.getByLabel("UI scale");
  const ready = async () =>
    page.waitForFunction(() => document.querySelector("select[aria-label='UI scale']:enabled"));
  await ready();
  const originalScale = await scale.inputValue();
  async function resize(value) {
    await scale.selectOption(value);
    await page.waitForFunction(
      (expected) =>
        document.querySelector("select[aria-label='UI scale']:enabled")?.value === expected,
      value,
    );
  }
  try {
    await resize(originalScale === "80" ? "90" : "80");
    for (const [win, width, height] of [
      [page, 660, 670],
      [main, 1100, 780],
    ]) {
      await win.waitForFunction(
        ([w, h]) =>
          Math.abs(innerWidth - w) <= 2 &&
          Math.abs(innerHeight - h) <= 2 &&
          document.documentElement.scrollHeight <= innerHeight + 1,
        [width, height],
      );
    }
  } finally {
    await resize(originalScale);
  }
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
  // Use a private clipboard substitute so testing never touches the user's clipboard.
  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, "writeText", {
      configurable: true,
      value: async (value) => {
        window.copied = value;
      },
    });
  });
  await button("Action builder").click();
  const field = (name) =>
    page.getByRole(
      name === "Seconds" ? "spinbutton" : name === "Replace all effects" ? "checkbox" : "combobox",
      { name, exact: true },
    );
  const test = button("Test action");
  await field("Preset type").selectOption("effect");
  await field("Seconds").fill("0");
  assert.ok(await button("Copy Arguments").isDisabled());
  await field("Seconds").fill("30");
  await field("When busy").selectOption("pause");
  await field("Replace all effects").check();
  const copy = async (label) => {
    await button("Copy " + label).click();
    return page.evaluate(() => window.copied);
  };
  assert.equal((await copy("Command")).toLowerCase(), exe.toLowerCase());
  const args = await copy("Arguments");
  assert.equal(args, "--control start effect default 30 pause replace");
  await button("HTTP").click();
  assert.equal(await copy("POST URL"), url);
  const body = await copy("JSON body");
  assert.deepEqual(JSON.parse(body), {
    type: "action",
    command: {
      type: "start",
      target: { kind: "effect", id: null },
      seconds: 30,
      overlap: "pause",
      replace: true,
    },
  });
  await test.click();
  await page.getByText(/Action submitted · Queue key/).waitFor();
  const checkQueue = async (key) => {
    const { queue } = await run(status);
    assert.deepEqual(queue, [
      { key, target: { kind: "effect", id: null }, paused: false, replace: true },
    ]);
    await run({ type: "action", command: { type: "cancel", key } });
  };
  await checkQueue((await run(status)).queue[0].key);
  const env = { ...process.env, LOCAL_TUBER_TOKEN: first };
  const issued = execFileSync(exe, args.split(" "), { env, timeout: 8000, encoding: "utf8" });
  await checkQueue(JSON.parse(issued).key);
  // Use the runner's PowerShell 7 for the same loopback connection as the
  // readiness checks. Keep Windows PowerShell support for local test runs.
  const shell = process.env.TUBER_TEST_POWERSHELL || "powershell.exe";
  const script = `$ErrorActionPreference='Stop'
    $ProgressPreference='SilentlyContinue'
    [Console]::Error.WriteLine("PowerShell $($PSVersionTable.PSVersion) started")
    $options=@{TimeoutSec=10; MaximumRedirection=0}
    if ($PSVersionTable.PSVersion.Major -ge 7) { $options.NoProxy=$true }
    else { $options.UseBasicParsing=$true }
    $headers=@{Authorization="Bearer $env:LOCAL_TUBER_TOKEN"}
    [Console]::Error.WriteLine("Submitting PowerShell action to Local Tuber")
    $response=Invoke-RestMethod @options -Method Post -Uri 'http://127.0.0.1:17832/v1' -Headers $headers -ContentType 'application/json' -Body $env:TUBER_BODY
    $response.key`;
  const ps = execFileSync(shell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script], {
    env: { ...env, TUBER_BODY: body },
    stdio: ["ignore", "pipe", "inherit"],
    timeout: 45000,
    encoding: "utf8",
    windowsHide: true,
  });
  await checkQueue(Number(ps));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const operation = field("Action");
  await operation.selectOption("mute");
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.ok(await test.isDisabled());
  await field("Test client").selectOption({ label: "Second" });
  await test.click();
  await page
    .locator("pre")
    .filter({ hasText: /Start microphone capture/ })
    .waitFor();
  await operation.selectOption("select");
  await test.click();
  await button("Cancel").click();
  await operation.selectOption("status");
  await test.click();
  await page.locator("pre").filter({ hasText: "selection" }).waitFor();
  await page.evaluate(() => {
    delete navigator.clipboard.writeText;
    delete window.copied;
  });
  await button("Integrations").click();
  await enabled.waitFor();
  console.log("Builder test, clipboard outputs, CLI and PowerShell automation passed");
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
  const subscribe = async () => {
    const stream = await fetch(url + "/events", {
      headers: headers(second),
      signal: AbortSignal.timeout(15000),
    });
    assert.equal(stream.status, 200);
    return stream.body.pipeThrough(new TextDecoderStream()).getReader();
  };
  const pending = await subscribe();
  const temporary = await post({ ...start, command: { ...start.command, seconds: 60 } }, second);
  const outstanding = (await temporary.json()).key;
  assert.ok(outstanding);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await enabled.click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByText(/Listening on/).waitFor({ state: "hidden" });
  const disabled = await post(status, second).catch(() => null);
  assert.ok(disabled === null || disabled.status === 401);
  while (!(await pending.read()).done) {
    // No event stream may survive disable/re-enable.
  }
  await enabled.click();
  await page.getByText(/Listening on/).waitFor();
  const resumed = await subscribe();
  const recovered = await (await post(status, second)).json();
  assert.equal(recovered.queue[0].key, outstanding);
  assert.equal((await post(status)).status, 401);
  const cancelled = await post(
    { type: "action", command: { type: "cancel", key: outstanding } },
    second,
  );
  assert.ok(cancelled.ok);
  let event = "";
  while (!event.includes("\n\n")) {
    const { done, value } = await resumed.read();
    assert.ok(!done);
    event += value;
  }
  assert.deepEqual(JSON.parse(event.split("\n\n")[0].replace(/^data:\s*/, "")), {
    type: "queue",
    current: null,
  });
  await resumed.cancel();
  assert.deepEqual((await (await post(status, second)).json()).queue, []);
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
