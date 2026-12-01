import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import { computePluginDigest } from "../src/main/services/plugins/plugin-store.ts";

const run = promisify(execFile);

test("the signing script and runtime compute the same digest", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "hydra-sign-plugin-"));
  let privateKeyPath;
  try {
    await fs.mkdir(path.join(root, "lib"));
    await fs.writeFile(
      path.join(root, "manifest.json"),
      JSON.stringify({
        schemaVersion: 1,
        id: "org.example.digest",
        name: "Digest",
        version: "1.0.0",
        sdkVersion: 1,
        entry: "index.js",
        permissions: [],
      })
    );
    // Create files in an order that differs from their sorted digest order.
    await fs.writeFile(path.join(root, "lib", "z.js"), "module.exports = 1;\n");
    await fs.writeFile(path.join(root, "index.js"), "module.exports = {};\n");
    await fs.writeFile(path.join(root, "lib", "a.js"), "module.exports = 2;\n");

    const { privateKey } = generateKeyPairSync("ed25519");
    privateKeyPath = path.join(root, "..", `key-${path.basename(root)}.pem`);
    await fs.writeFile(
      privateKeyPath,
      privateKey.export({ type: "pkcs8", format: "pem" })
    );

    const { stdout } = await run(
      process.execPath,
      ["scripts/sign-plugin.mjs", root, "org.example.test-key"],
      {
        env: {
          ...process.env,
          HYDRA_PLUGIN_PRIVATE_KEY: privateKeyPath,
          // Digest order must not depend on the signer host's locale.
          LANG: "tr_TR.UTF-8",
          LC_ALL: "tr_TR.UTF-8",
        },
      }
    );

    const expectedDigest = await computePluginDigest(root);
    assert.match(stdout, new RegExp(`\\(${expectedDigest}\\)`));

    const signature = JSON.parse(
      await fs.readFile(path.join(root, "signature.json"), "utf8")
    );
    assert.equal(signature.keyId, "org.example.test-key");
    assert.equal(
      verify(
        null,
        Buffer.from(expectedDigest, "hex"),
        createPublicKey(privateKey),
        Buffer.from(signature.signature, "base64")
      ),
      true
    );
  } finally {
    if (privateKeyPath) await fs.rm(privateKeyPath, { force: true });
    await fs.rm(root, { recursive: true, force: true });
  }
});
