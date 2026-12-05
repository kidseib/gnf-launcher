#!/usr/bin/env node
import { createHash, createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

const [keyId, extensionKeyPath] = process.argv.slice(2);
if (!keyId || !extensionKeyPath) {
  console.error(
    "Usage: node scripts/verify-publisher-key.mjs <key-id> <extensions-public-key.pem>"
  );
  process.exit(2);
}

const brandingPath = path.resolve("src/main/branding.ts");
const branding = readFileSync(brandingPath, "utf8");
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const blockPattern = new RegExp(
  `\\{\\s*keyId:\\s*["']${escapeRegExp(keyId)}["'][\\s\\S]*?\\n\\s*\\},?`,
  "g"
);

let publisher;
for (const match of branding.matchAll(blockPattern)) {
  const block = match[0];
  if (!new RegExp(`keyId:\\s*["']${escapeRegExp(keyId)}["']`).test(block)) {
    continue;
  }
  const publicKeyPem = block.match(/publicKeyPem:\s*`([\s\S]*?)`/)?.[1];
  const status = block.match(/status:\s*["']([^"']+)["']/)?.[1];
  if (publicKeyPem && status) {
    publisher = { publicKeyPem, status };
    break;
  }
}

if (!publisher) {
  console.error(`::error::Publisher ${keyId} is not in the launcher key ring`);
  process.exit(1);
}
if (publisher.status !== "active") {
  console.error(
    `::error::Publisher ${keyId} is ${publisher.status}, not the active ring key`
  );
  process.exit(1);
}

const normalize = (pem) =>
  createPublicKey(pem).export({ type: "spki", format: "der" });
const launcherKey = normalize(publisher.publicKeyPem);
const extensionKey = normalize(readFileSync(extensionKeyPath, "utf8"));
const fingerprint = (der) => createHash("sha256").update(der).digest("hex");

if (!launcherKey.equals(extensionKey)) {
  console.error(
    `::error::${keyId} in extensions does not match the active launcher ring key`
  );
  process.exit(1);
}

console.log(`PUBLISHER_KEY_ID ${keyId}`);
console.log(`PUBLISHER_FINGERPRINT ${fingerprint(launcherKey)}`);
console.log("PUBLISHER_KEY_MATCH yes");
