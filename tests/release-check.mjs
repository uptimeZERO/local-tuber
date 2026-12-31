// Offline exercise of both jobs. No GitHub token or network access.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { checksRun, metadata, releaseNotes, run } from "../scripts/release.mjs";

const repo = "owner/local-tuber";
const sha = "a".repeat(40);
const env = {
  GITHUB_REPOSITORY: repo,
  GITHUB_REF_NAME: "main",
  GITHUB_SHA: sha,
  GITHUB_STEP_SUMMARY: "summary.md",
};
const checks = {
  head_branch: "main",
  head_sha: sha,
  head_repository: { full_name: repo },
  event: "push",
  id: 42,
  status: "completed",
  conclusion: "success",
  html_url: "https://github.com/" + repo + "/actions/runs/42",
};
for (const change of [
  { head_sha: "b".repeat(40) },
  { event: "pull_request" },
  { head_branch: "work" },
  { head_repository: { full_name: "fork/local-tuber" } },
]) {
  assert.throws(() => checksRun([{ ...checks, ...change }], repo, "main", sha), /exact commit/);
}
assert.throws(
  () => checksRun([{ ...checks, status: "in_progress", conclusion: null }], repo, "main", sha),
  /still in_progress/,
);
assert.throws(
  () =>
    checksRun([{ ...checks, conclusion: "failure" }, checks], repo, "main", sha, (id) => {
      assert.equal(id, checks.id);
      return [
        {
          name: "windows",
          conclusion: "failure",
          html_url: checks.html_url + "/job/123",
          steps: [{ name: "Stage downloads", conclusion: "failure" }],
        },
      ];
    }),
  /windows \(failure\) at Stage downloads .*\/job\/123/,
);
const notes = releaseNotes("[A](README.md#here) [B](https://example.org)", repo, sha);
assert(notes.includes("Unsigned installer") && notes.includes("Portable"));
assert(
  notes.includes(
    "[A](https://github.com/" + repo + "/blob/" + sha + "/README.md#here) [B](https://example.org)",
  ),
);

const root = process.cwd();
const temp = mkdtempSync(join(tmpdir(), "tuber-release-"));
const { version, tag, files } = metadata();
const assets = [...files, "SHA256SUMS"];
assert.deepEqual(
  files,
  ["unsigned-installer", "portable"].map(
    (kind) => "Local-Tuber_" + version + "_x64-" + kind + ".zip",
  ),
);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const downloads = assets.map((name) => {
  if (process.env.TUBER_RELEASE_FIXTURE)
    return readFileSync(resolve(root, process.env.TUBER_RELEASE_FIXTURE, name));
  if (name === "SHA256SUMS")
    return Buffer.from(files.map((file) => digest(file) + " *" + file).join("\r\n"));
  return Buffer.from(name);
});
const artifacts = assets.map((name, id) => ({
  name,
  id,
  expired: false,
  digest: "sha256:" + digest(downloads[id]),
}));
let tags = [],
  draft,
  corrupt = false;
const gh = (...args) => {
  const [command, endpoint] = args;
  if (command === "release") {
    assert.equal(endpoint, "create");
    assert.equal(args[2], tag);
    assert(args.includes("--draft"));
    assert.equal(args.includes("--prerelease"), version.startsWith("0."));
    assert.equal(args[args.indexOf("--target") + 1], sha);
    assert.deepEqual(
      args.slice(-3),
      assets.map((f) => join("release-files", f)),
    );
    draft = {
      tag_name: tag,
      target_commitish: sha,
      draft: true,
      prerelease: version.startsWith("0."),
      assets: assets.map((name, id) => ({ name, state: "uploaded", id })),
    };
    return "https://github.com/" + repo + "/releases/draft";
  }
  assert.equal(command, "api");
  if (endpoint.endsWith("actions/runs/42/artifacts?per_page=100"))
    return JSON.stringify({ artifacts });
  if (endpoint.endsWith("/zip")) return downloads[Number(endpoint.split("/").at(-2))];
  if (endpoint.includes("actions/workflows/checks.yml/runs?head_sha=" + sha))
    return JSON.stringify({ workflow_runs: [checks] });
  if (endpoint.endsWith("matching-refs/tags/" + tag)) return JSON.stringify(tags);
  if (endpoint.endsWith("/releases?per_page=100")) return JSON.stringify([draft ? [draft] : []]);
  assert(endpoint.includes("/releases/assets/"));
  const file = assets[Number(endpoint.split("/").at(-1))];
  return corrupt ? Buffer.from("changed") : readFileSync(join("release-files", file));
};

try {
  for (const path of [
    "README.md",
    "CHANGELOG.md",
    "package.json",
    "package-lock.json",
    "src-tauri/tauri.conf.json",
    "src-tauri/Cargo.toml",
    "src-tauri/Cargo.lock",
  ]) {
    cpSync(path, join(temp, path));
  }
  process.chdir(temp);
  artifacts[0].expired = true;
  assert.throws(() => run("prepare", env, gh), /Expected one current Checks artifact/);
  artifacts[0].expired = false;
  rmSync("release-files", { recursive: true });
  const original = downloads[0];
  downloads[0] = Buffer.from("changed");
  assert.throws(() => run("prepare", env, gh), /Artifact digest mismatch/);
  downloads[0] = original;
  rmSync("release-files", { recursive: true });
  run("prepare", env, gh);
  for (const [i, file] of files.entries())
    assert.deepEqual(readFileSync(join("release-files", file)), downloads[i]);
  assert(!draft);
  assert.deepEqual(readdirSync("release-files").sort(), [...assets, "notes.md"].sort());
  const sums = readFileSync("release-files/SHA256SUMS", "utf8");
  assert.equal(sums.trim().split("\n").length, 2);
  writeFileSync("release-files/SHA256SUMS", sums.replace(/^[a-f0-9]{64}/, "0".repeat(64)));
  assert.throws(() => run("draft", env, gh), /Invalid download/);
  writeFileSync("release-files/SHA256SUMS", sums);
  tags = [{ ref: "refs/tags/" + tag }];
  assert.throws(() => run("draft", env, gh), /Tag already exists/);
  tags = [];
  run("draft", env, gh);
  assert.throws(() => run("draft", env, gh), /already exists/);
  draft = undefined;
  corrupt = true;
  assert.throws(() => run("draft", env, gh), /Uploaded bytes differ/);
  console.log("Offline Windows release checks passed.");
} finally {
  process.chdir(root);
  rmSync(temp, { recursive: true, force: true });
}
