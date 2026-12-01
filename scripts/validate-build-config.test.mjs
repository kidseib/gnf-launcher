import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "validate-build-config.mjs"
);

const run = (env) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [script], {
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.once("close", (code) => resolve({ code, stdout, stderr }));
  });

test("missing variables use the verified defaults", async () => {
  const result = await run({
    MAIN_VITE_API_URL: "",
    MAIN_VITE_AUTH_URL: "",
    MAIN_VITE_CHECKOUT_URL: "",
    MAIN_VITE_EXTERNAL_RESOURCES_URL: "",
    RENDERER_VITE_EXTERNAL_RESOURCES_URL: "",
  });

  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /hydra-api-us-east-1\.losbroxas\.org/);
  assert.match(result.stdout, /Service configuration OK/);
});

test("a malformed API URL fails the build", async () => {
  const result = await run({ MAIN_VITE_API_URL: "not a url" });

  assert.equal(result.code, 1);
  assert.match(result.stderr, /MAIN_VITE_API_URL is not a valid absolute URL/);
});

test("public plain http is rejected outside loopback", async () => {
  const result = await run({ MAIN_VITE_AUTH_URL: "http://example.test/auth" });

  assert.equal(result.code, 1);
  assert.match(result.stderr, /must use https outside loopback/);
});
