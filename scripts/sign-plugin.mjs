#!/usr/bin/env node
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
} from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

const [packagePath, keyId = "local-development"] = process.argv.slice(2);

if (!packagePath) {
  console.error(
    "Usage: GNF_PLUGIN_PRIVATE_KEY=/path/key.pem node scripts/sign-plugin.mjs <plugin-directory> [keyId]"
  );
  process.exit(2);
}

const privateKeyPath =
  process.env.GNF_PLUGIN_PRIVATE_KEY ?? process.env.HYDRA_PLUGIN_PRIVATE_KEY;
if (!privateKeyPath) {
  console.error(
    "Set GNF_PLUGIN_PRIVATE_KEY (or HYDRA_PLUGIN_PRIVATE_KEY) to an Ed25519 private key PEM."
  );
  process.exit(2);
}

const root = path.resolve(packagePath);
const manifestPath = path.join(root, "manifest.json");
if (!fs.existsSync(manifestPath)) {
  console.error(`No manifest.json in ${root}`);
  process.exit(2);
}

const listFiles = async (directory, relative = "") => {
  const files = [];
  const entries = await fsp.readdir(directory, { withFileTypes: true });
  entries.sort((left, right) =>
    left.name < right.name ? -1 : left.name > right.name ? 1 : 0
  );
  for (const entry of entries) {
    const entryRelative = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) {
      throw new Error(`Symlink not allowed: ${entryRelative}`);
    }
    if (entry.isDirectory()) {
      files.push(
        ...(await listFiles(path.join(directory, entry.name), entryRelative))
      );
    } else if (entry.isFile()) {
      files.push(entryRelative);
    } else {
      throw new Error(`Unsupported entry: ${entryRelative}`);
    }
  }
  // Keep the same depth-first, directory-entry order as the runtime digest.
  return files;
};

const digestFor = async () => {
  const hash = createHash("sha256");
  for (const relative of await listFiles(root)) {
    if (relative === "signature.json") continue;
    const contents = await fsp.readFile(path.join(root, relative));
    hash.update(`${relative}\0${contents.length}\0`);
    hash.update(contents);
  }
  return hash.digest();
};

const digest = await digestFor();
const privateKey = createPrivateKey(await fsp.readFile(privateKeyPath, "utf8"));
if (privateKey.asymmetricKeyType !== "ed25519") {
  console.error("The private key must be Ed25519.");
  process.exit(2);
}

const signature = sign(null, digest, privateKey).toString("base64");
const publicKey = createPublicKey(privateKey)
  .export({ type: "spki", format: "pem" })
  .toString();

const signatureFile = path.join(root, "signature.json");
await fsp.writeFile(
  signatureFile,
  `${JSON.stringify({ algorithm: "ed25519", keyId, signature }, null, 2)}\n`
);

console.log(`Signed ${path.basename(root)} (${digest.toString("hex")})`);
console.log(`Wrote ${signatureFile}`);
console.log("\nAdd this to <userData>/plugins/trusted-keys.json:");
console.log(JSON.stringify({ [keyId]: publicKey }, null, 2));
