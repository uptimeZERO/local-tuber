import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
try {
  const page = await browser.newPage({ viewport: { width: 660, height: 670 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://panel.test/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ path: "dist" + (path === "/" ? "/index.html" : path) });
  });
  await page.addInitScript(() => {
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "settings" } },
      transformCallback: (h) => h,
      async invoke(cmd, args) {
        if (cmd === "plugin:event|listen") return 1;
        if (cmd === "plugin:app|version") return "0.6.8";
        if (cmd === "ui_scale") return [100, 100];
        if (cmd === "integrations") return { enabled: false, clients: [] };
        if (cmd === "backup") {
          const op = args.operation;
          if (op.type === "cancel") {
            window.cancelled = true;
            return;
          }
          if (op.type === "export") return "test.ltbackup";
          if (op.type === "apply") {
            window.applied = op.choices;
            return;
          }
          return {
            id: "session",
            characters: 3,
            globals: 1,
            effects: 2,
            hotkeys: 1,
            scale: 110,
            active: "Studio",
            port: 17831,
            clients: [],
            audio: { mode: "direct", mic: "Mic" },
            thresholds: { start: -35, stop: -42, hold: 200 },
            conflicts: ["Character", "Effect", "Shortcut"].map((kind) => ({
              key: kind,
              kind,
              name: kind === "Shortcut" ? "F8" : "Glow",
              alternative: kind === "Shortcut" ? "" : "Glow (imported)",
              detail: "",
            })),
          };
        }
      },
    };
  });
  await page.goto("http://panel.test/#settings-backup");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const review = page.getByRole("heading", { name: "Review import" });
  await button("Export backup").click();
  await page.getByText("Saved to test.ltbackup").waitFor();
  for (const reducedMotion of ["no-preference", "reduce"]) {
    await page.emulateMedia({ reducedMotion });
    await button("Integrations").click();
    await button("Backups").click();
    await button("Import from folder").click();
    await review.waitFor();
    assert.equal(await button("Restore & restart").isDisabled(), true);
    await page.getByRole("checkbox").check();
    await page.getByLabel("Character Glow").selectOption("false");
    await page.waitForFunction(
      () => document.querySelector('[aria-label="Effect Glow"]')?.value === "false",
    );
    await page.getByLabel("Shortcut F8").selectOption("true");
    await button("Restore & restart").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await dialog.waitFor({ state: "hidden" });
    await button("Cancel").click();
    await button("Export backup").waitFor();
    await page.waitForFunction(() => window.cancelled);
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.documentElement.scrollHeight <= innerHeight,
      ),
    );
  }
  await button("Restore backup").click();
  await page.getByRole("checkbox").check();
  await page.getByLabel("Character Glow").selectOption("true");
  await page.waitForFunction(
    () => document.querySelector('[aria-label="Effect Glow"]')?.value === "true",
  );
  await page.getByLabel("Shortcut F8").selectOption("false");
  await button("Restore & restart").click();
  await page.getByRole("dialog").getByRole("button", { name: "Restore & restart" }).click();
  await page.waitForFunction(() => window.applied);
  assert.deepEqual(await page.evaluate(() => window.applied), {
    Character: true,
    Effect: true,
    Shortcut: false,
  });
  assert.deepEqual(errors, []);
  console.log(
    "Backup navigation, conflicts, cancellation, confirmation and reduced motion passed.",
  );
} finally {
  await browser.close();
}
