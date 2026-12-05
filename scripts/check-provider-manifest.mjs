#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { assertProviderManifest } from "./provider-identities.mjs";

const [provider, manifestPath] = process.argv.slice(2);
if (!provider || !manifestPath) {
  console.error(
    "usage: node check-provider-manifest.mjs <provider> <manifest.json>"
  );
  process.exit(2);
}

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
const expected = assertProviderManifest(provider, manifest);
console.log(`PROVIDER ${provider}`);
console.log(`PLUGIN_ID ${expected.id}`);
console.log(`PLUGIN_VERSION ${expected.version}`);
