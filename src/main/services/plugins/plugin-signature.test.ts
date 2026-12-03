import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  validateTrustedPluginKey,
  verifyPluginPackage,
} from "./plugin-signature.ts";

test("accepts only canonical Ed25519 public keys", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicPem = publicKey
    .export({ type: "spki", format: "pem" })
    .toString();
  const privatePem = privateKey
    .export({ type: "pkcs8", format: "pem" })
    .toString();

  assert.equal(validateTrustedPluginKey(publicPem), publicPem.trim());
  assert.throws(
    () => validateTrustedPluginKey(privatePem),
    /plugin\/trusted-key-is-private/
  );
  assert.throws(
    () =>
      validateTrustedPluginKey(
        generateKeyPairSync("rsa", { modulusLength: 2048 })
          .publicKey.export({ type: "spki", format: "pem" })
          .toString()
      ),
    /plugin\/trusted-key-not-ed25519/
  );
});

const digest = "a".repeat(64);

test("verifies a signature from a trusted key and rejects tampering", async () => {
  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-sig-"));
  try {
    const { publicKey, privateKey } = generateKeyPairSync("ed25519");
    const signature = sign(null, Buffer.from(digest, "hex"), privateKey);
    const trustedKeys = {
      "test-key": publicKey.export({ type: "spki", format: "pem" }).toString(),
    };

    await fsp.writeFile(
      path.join(directory, "signature.json"),
      JSON.stringify({
        algorithm: "ed25519",
        keyId: "test-key",
        signature: signature.toString("base64"),
      })
    );

    assert.deepEqual(
      await verifyPluginPackage(directory, digest, trustedKeys),
      {
        trust: "verified",
        keyId: "test-key",
      }
    );

    await assert.rejects(
      verifyPluginPackage(directory, "b".repeat(64), trustedKeys),
      /plugin\/signature-invalid/
    );
  } finally {
    await fsp.rm(directory, { recursive: true, force: true });
  }
});

test("does not trust a signature from an unknown key", async () => {
  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), "hydra-sig-"));
  try {
    const { privateKey } = generateKeyPairSync("ed25519");
    const signature = sign(null, Buffer.from(digest, "hex"), privateKey);
    await fsp.writeFile(
      path.join(directory, "signature.json"),
      JSON.stringify({
        algorithm: "ed25519",
        keyId: "unknown",
        signature: signature.toString("base64"),
      })
    );

    assert.deepEqual(await verifyPluginPackage(directory, digest, {}), {
      trust: "unsigned",
      keyId: "unknown",
    });
  } finally {
    await fsp.rm(directory, { recursive: true, force: true });
  }
});
