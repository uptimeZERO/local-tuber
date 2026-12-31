// This script runs without npm install in both jobs. Only the draft job can write.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n");
const json = (path) => JSON.parse(read(path));
const hash = (data) => createHash("sha256").update(data).digest("hex");
const output = "release-files";
const manifest = "SHA256SUMS";

export function metadata() {
  const { version } = json("package.json");
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const lock = json("package-lock.json");
  for (const other of [
    lock.version,
    lock.packages[""].version,
    json("src-tauri/tauri.conf.json").version,
    ...["Cargo.toml", "Cargo.lock"].map(
      (name) => read("src-tauri/" + name).match(/^name = "local-tuber"\nversion = "([^"]+)"/m)?.[1],
    ),
  ])
    assert.equal(other, version, "Version mismatch in npm, Cargo or Tauri files");
  const sections = read("CHANGELOG.md").split(/^## /m).slice(1);
  const entry = sections[0]?.split("\n");
  assert.equal(
    entry?.[0].split(" ")[0],
    version,
    "The newest changelog heading must match package.json",
  );
  const notes = entry.slice(1).join("\n").trim();
  assert(notes, "Add release notes to CHANGELOG.md");
  const files = ["unsigned-installer.zip", "portable.zip"].map(
    (suffix) => "Local-Tuber_" + version + "_x64-" + suffix,
  );
  const readme = read("README.md");
  assert(
    readme.includes("version-" + version + "-") && files.every((f) => readme.includes(f)),
    "Update the README version badge and Windows downloads",
  );
  return { version, tag: "v" + version, files, notes };
}

export function verifiedManifest(dir, files) {
  const lines = read(join(dir, manifest)).trimEnd().split("\n");
  return files
    .map((file) => {
      const hashes = lines
        .map((line) => line.match(/^([a-f0-9]{64}) [ *](.+)$/i))
        .filter((m) => m?.[2] === file);
      assert.equal(hashes.length, 1, "Expected one checksum for " + file);
      const bytes = readFileSync(join(dir, file));
      assert(
        bytes.length > 0 && hash(bytes) === hashes[0][1].toLowerCase(),
        "Invalid download: " + file,
      );
      return hash(bytes) + "  " + file + "\n";
    })
    .join("");
}

export function checksRun(runs, repo, branch, sha, jobsForRun) {
  const run = runs.find(
    (r) =>
      ["push", "workflow_dispatch"].includes(r.event) &&
      r.head_repository?.full_name === repo &&
      r.head_branch === branch &&
      r.head_sha === sha,
  );
  assert(run, "Run Checks on the default branch for this exact commit first.");
  if (run.status !== "completed") {
    throw new Error(
      "Checks is still " + run.status + ". Wait for it to finish, then retry: " + run.html_url,
    );
  }
  if (run.conclusion !== "success") {
    const failures = jobsForRun(run.id)
      .filter(
        (job) => job.conclusion && job.conclusion !== "success" && job.conclusion !== "skipped",
      )
      .map((job) => {
        const step = job.steps?.find((s) => s.conclusion === "failure");
        return (
          job.name +
          " (" +
          job.conclusion +
          ")" +
          (step ? " at " + step.name : "") +
          " " +
          job.html_url
        );
      });
    throw new Error(
      ["Checks ended with " + run.conclusion + ". Review " + run.html_url, ...failures].join("\n"),
    );
  }
  return run;
}

export function releaseNotes(notes, repo, sha) {
  return (
    "### Choose one Windows x64 download\n\n" +
    "- **Unsigned installer** — Extract the ZIP and run the setup EXE for a Start menu shortcut and a standard Windows installation.\n" +
    "- **Portable** — Extract the whole ZIP into a writable folder and run `local-tuber.exe` without installing. Keep the `Data` folder with the app when moving or updating it.\n\n" +
    "Both builds are unsigned and require Microsoft Edge WebView2. Windows may show an unknown publisher warning.\n\n" +
    "### Release notes\n\n" +
    notes.replace(
      /\]\((?![a-z]+:|#|\/)([^)]+)\)/gi,
      (_, path) =>
        "](https://github.com/" + repo + "/blob/" + sha + "/" + path.replace(/^\.\//, "") + ")",
    ) +
    "\n"
  );
}

export function run(mode, env, gh) {
  const {
    GITHUB_REPOSITORY: repo,
    GITHUB_REF_NAME: branch,
    GITHUB_SHA: sha,
    GITHUB_STEP_SUMMARY: summary,
  } = env;
  assert.match(sha, /^[a-f0-9]{40}$/);
  const { version, tag, files, notes } = metadata();
  const api = (path, ...args) => JSON.parse(gh("api", "repos/" + repo + "/" + path, ...args));
  const body = releaseNotes(notes, repo, sha);
  const noteFile = join(output, "notes.md");
  const sums = join(output, manifest);
  if (mode === "prepare") {
    const query =
      "actions/workflows/checks.yml/runs?head_sha=" + sha + "&branch=" + encodeURIComponent(branch);
    const run = checksRun(
      api(query).workflow_runs,
      repo,
      branch,
      sha,
      (id) => api("actions/runs/" + id + "/jobs").jobs,
    );
    console.log("Using " + run.html_url);
    const { artifacts } = api("actions/runs/" + run.id + "/artifacts?per_page=100");
    mkdirSync(output);
    // Checks uploads raw files. Preserve the ZIP bytes rather than extracting their contents.
    for (const file of [...files, manifest]) {
      const matches = artifacts.filter((a) => a.name === file && !a.expired);
      assert.equal(matches.length, 1, "Expected one current Checks artifact for " + file);
      const [artifact] = matches;
      const bytes = gh("api", "repos/" + repo + "/actions/artifacts/" + artifact.id + "/zip");
      assert.equal(
        "sha256:" + hash(bytes),
        artifact.digest,
        "Artifact digest mismatch for " + file,
      );
      writeFileSync(join(output, file), bytes);
    }
    const checksums = verifiedManifest(output, files);
    writeFileSync(sums, checksums);
    writeFileSync(noteFile, body);
    appendFileSync(
      summary,
      "## Local Tuber " +
        tag +
        " · Windows x64\n\n[Checks run](" +
        run.html_url +
        ") for " +
        sha +
        "\n\n~~~\n" +
        checksums +
        "~~~\n\n" +
        body,
    );
    return;
  }
  assert.equal(mode, "draft");
  assert.equal(read(noteFile), body, "Prepared notes do not match the selected revision");
  assert.equal(read(sums), verifiedManifest(output, files), "Unexpected release manifest");
  const releases = () =>
    api("releases?per_page=100", "--paginate", "--slurp")
      .flat()
      .filter((r) => r.tag_name === tag);
  assert(
    !releases().length,
    "A release or draft already exists for " + tag + ". Review it in GitHub Releases.",
  );
  const tags = api("git/matching-refs/tags/" + tag);
  assert(!tags.some((t) => t.ref === "refs/tags/" + tag), "Tag already exists: " + tag);
  const assets = [...files, manifest];
  const prerelease = version.startsWith("0.");
  const url = gh(
    "release",
    "create",
    tag,
    "--draft",
    "--target",
    sha,
    "--title",
    "Local Tuber " + version,
    "--notes-file",
    noteFile,
    ...(prerelease ? ["--prerelease"] : []),
    ...assets.map((f) => join(output, f)),
  )
    .toString()
    .trim();
  appendFileSync(summary, "[Review draft " + tag + "](" + url + ")\n\n");
  const [draft] = releases();
  assert(
    draft?.draft && draft.target_commitish === sha && draft.prerelease === prerelease,
    "Unexpected GitHub draft. Inspect it before publishing.",
  );
  assert.equal(draft.assets.length, assets.length);
  for (const name of assets) {
    const asset = draft.assets.find((a) => a.name === name);
    assert(asset?.state === "uploaded", "Missing asset: " + name);
    const bytes = gh(
      "api",
      "repos/" + repo + "/releases/assets/" + asset.id,
      "-H",
      "Accept: application/octet-stream",
    );
    assert.equal(
      hash(bytes),
      hash(readFileSync(join(output, name))),
      "Uploaded bytes differ: " + name,
    );
  }
  appendFileSync(
    summary,
    "Verified all three draft downloads. Review and publish manually when ready.\n",
  );
}

if (import.meta.main) {
  run(process.argv[2], process.env, (...args) =>
    execFileSync("gh", args, { maxBuffer: 128 * 1024 * 1024 }),
  );
}
