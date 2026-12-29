const select = (files, commands) => {
  const paths = files.filter(
    (f) =>
      !f.endsWith("PNGTuber-Plan.md") &&
      !/(^|[/\\])(gen|dist|overlay-dist|target|node_modules|bindings|generated)[/\\]|(package-lock|npm-shrinkwrap)\.json$/.test(
        f,
      ),
  );
  return paths.length
    ? commands.map((c) => c + " " + paths.map((p) => '"' + p.replaceAll("\\", "/") + '"').join(" "))
    : [];
};
export default {
  "*.{js,jsx,ts,tsx,mjs,cjs,mts,cts}": (files) => select(files, ["oxlint --fix", "oxfmt --write"]),
  "*.{css,html,json,md,yml,yaml}": (files) => select(files, ["oxfmt --write"]),
};
