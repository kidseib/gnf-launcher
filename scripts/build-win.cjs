// Run electron-builder with the arguments Yarn forwards (for example
// `--publish never`), then guard the package. Keeping the assertion out of the
// package.json command avoids forwarding those flags to the assertion instead
// of electron-builder.
const { spawnSync } = require("node:child_process");
const path = require("node:path");

const builder = require.resolve("electron-builder/out/cli/cli.js");
const forwarded = process.argv.slice(2);

console.log(`[build-win] electron-builder --win ${forwarded.join(" ")}`);
const build = spawnSync(process.execPath, [builder, "--win", ...forwarded], {
  stdio: "inherit",
  env: process.env,
});
if (build.error) {
  console.error(`[build-win] electron-builder failed to start: ${build.error}`);
  process.exit(1);
}
if (build.status !== 0) {
  process.exit(build.status ?? 1);
}

const guard = spawnSync(
  process.execPath,
  [path.join(__dirname, "assert-packaged-launch.cjs"), "--output", "dist"],
  { stdio: "inherit", env: process.env }
);
if (guard.error) {
  console.error(`[build-win] launch assertion failed to start: ${guard.error}`);
  process.exit(1);
}
process.exit(guard.status ?? 1);
