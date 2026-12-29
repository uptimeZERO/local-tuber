// Generate from the resolved native target and installed production npm packages.
// Include build dependencies conservatively. Keep local paths out of the result.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const read = (path) => readFileSync(path, "utf8").replaceAll("\r\n", "\n").trim();
const target =
  process.env.TAURI_ENV_TARGET_TRIPLE ||
  execFileSync("rustc", ["-vV"], { encoding: "utf8" }).match(/^host: (\S+)/m)[1];
const metadata = JSON.parse(
  execFileSync(
    "cargo",
    [
      "metadata",
      "--locked",
      "--manifest-path",
      "src-tauri/Cargo.toml",
      "--format-version",
      "1",
      "--filter-platform",
      target,
      "--features",
      "custom-protocol",
    ],
    { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  ),
);
const components = [];
const texts = new Map();
const review = [];
function collect(name, folder, license, source, extra) {
  const files = new Set(
    readdirSync(folder)
      .filter((file) => /^(licen[cs]e|notice|copying|copyright|unlicense)([._-]|$)/i.test(file))
      .map((file) => join(folder, file)),
  );
  if (extra) files.add(extra);
  const ids = [];
  for (const file of Array.from(files).sort()) {
    if (!statSync(file).isFile()) continue;
    const text = read(file);
    if (!text || text.includes("\0")) continue;
    if (!texts.has(text)) texts.set(text, texts.size + 1);
    ids.push(texts.get(text));
  }
  const terms = license || "See upstream licence file";
  components.push(
    [name, terms, source, ids.length ? "Texts " + ids.join(", ") : "See source"].join(" | "),
  );
  if (!ids.length || !license) review.push(name);
}
// Some workspace crates omit their repository-level licence from the crate archive.
const shared = {
  "dlopen2_derive-0.4.3": "dlopen2-0.8.2",
  "include_dir_macros-0.7.4": "include_dir-0.7.4",
  "webview2-com-sys-0.39.1": "webview2-com-0.39.1",
};
const mpl = metadata.packages.find((p) => p.name === "cssparser" && p.license === "MPL-2.0");
for (const p of metadata.packages.filter((p) => p.source)) {
  const id = p.name + "-" + p.version;
  // objc2 publishes a licensing discussion instead of a standalone notice.
  // Keep those entries flagged for review against the actual macOS SDK.
  if (p.repository === "https://github.com/madsmtm/objc2") {
    const { git } = JSON.parse(read(join(dirname(p.manifest_path), ".cargo_vcs_info.json")));
    components.push(
      [
        p.name + " " + p.version,
        p.license,
        "https://crates.io/crates/" + p.name + "/" + p.version,
        "Review " + p.repository + "/blob/" + git.sha1 + "/LICENSE.md",
      ].join(" | "),
    );
    review.push(p.name + " " + p.version);
    continue;
  }
  const upstream = "scripts/licences/" + (shared[id] ?? id) + ".txt";
  let extra = p.license_file;
  if (existsSync(upstream)) extra = upstream;
  if (p.name === "selectors" && p.license === "MPL-2.0" && mpl)
    extra = join(dirname(mpl.manifest_path), "LICENSE");
  collect(
    p.name + " " + p.version,
    dirname(p.manifest_path),
    p.license,
    "https://crates.io/crates/" + p.name + "/" + p.version,
    extra,
  );
}
for (const [folder, p] of Object.entries(JSON.parse(read("package-lock.json")).packages)) {
  if (!folder || p.dev) continue;
  const name = JSON.parse(read(join(folder, "package.json"))).name;
  collect(
    name + " " + p.version,
    folder,
    p.license,
    "https://www.npmjs.com/package/" + name + "/v/" + p.version,
  );
}
const output = [
  "Local Tuber " +
    JSON.parse(read("package.json")).version +
    " third-party components (" +
    target +
    ")",
  "Includes build dependencies. See README.txt for scope and platform notices.",
  ...(review.length
    ? [
        "Review upstream terms for packages without a root licence text or identifier",
        ...review.sort(),
      ]
    : []),
  "",
  "Package | Declared licence | Source | Included texts",
  ...components.sort(),
  ...Array.from(texts, ([text, id]) => "\n===== Text " + id + " =====\n\n" + text),
];
writeFileSync("src-tauri/notices/THIRD-PARTY.txt", output.join("\n") + "\n");
console.log(
  target,
  components.length,
  "dependencies,",
  texts.size,
  "unique texts.",
  review.length,
  "to check upstream.",
);
