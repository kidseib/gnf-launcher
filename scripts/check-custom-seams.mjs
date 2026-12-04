#!/usr/bin/env node
/**
 * Fails CI when a merge silently deletes one of the registration points this
 * fork depends on. Upstream merges are allowed to touch these files; they are
 * not allowed to remove our seams without a human noticing.
 */
import { existsSync, readFileSync } from "node:fs";

const seams = [
  {
    file: "src/main/branding.ts",
    marker: "gg.hydra.moreintegrations",
    description: "independent install identity and update feed",
  },
  {
    file: "src/main/branding.ts",
    marker: "Your games. Finally found.",
    description: "GNF product tagline",
  },
  {
    file: "src/main/branding.ts",
    marker: 'channel: "beta"',
    description: "GNF beta update channel",
  },
  {
    file: "src/main/update-policy.ts",
    marker: "getUpdateChannel",
    description: "GNF channel selection for stable and beta",
  },
  {
    file: "src/main/constants.ts",
    marker: "selectProfileRoot",
    description: "safe profile resolution",
  },
  {
    file: "src/main/index.ts",
    marker: "getUpdateFeed()",
    description: "own update feed registration",
  },
  {
    file: "src/main/services/update-manager.ts",
    marker: "decideUpdate",
    description: "fork update policy gate",
  },
  {
    file: "src/main/events/epic/assert-trusted-sender.ts",
    marker: "assertTrustedRendererSender",
    description: "shared renderer trust guard",
  },
  {
    file: "src/main/events/library/itch-library.ts",
    marker: "itch-ipc-untrusted",
    description: "itch.io IPC guard",
  },
  {
    file: "src/main/events/library/index.ts",
    marker: "./itch-library",
    description: "itch.io event registration",
  },
  {
    file: "src/preload/index.ts",
    marker: "importItchLibrary",
    description: "itch.io preload bridge",
  },
  {
    file: "src/renderer/src/declaration.d.ts",
    marker: "importItchLibrary",
    description: "itch.io renderer typing",
  },
  {
    file: "src/main/services/providers/provider-contract.ts",
    marker: "planProviderImport",
    description: "provider identity/merge contract",
  },
  {
    file: "src/main/services/itch/itch-service.ts",
    marker: "migrateItchLibraryOnStartup",
    description: "itch legacy migration and service",
  },
  {
    file: "src/main/events/library/itch-library.ts",
    marker: "importItchLibraryWithButler",
    description: "itch import provider wiring",
  },
  {
    file: "src/main/index.ts",
    marker: "migrateItchLibraryOnStartup",
    description: "itch startup migration registration",
  },
  {
    file: "electron-builder.yml",
    marker: "repo: hydra-more-integrations",
    description: "fork publish target",
  },
  {
    file: "electron-builder.yml",
    marker: "owner: kidseib",
    description: "fork publish owner",
  },
];

const failures = [];

for (const seam of seams) {
  if (!existsSync(seam.file)) {
    failures.push(`${seam.file}: missing file (${seam.description})`);
    continue;
  }

  const contents = readFileSync(seam.file, "utf8");
  if (!contents.includes(seam.marker)) {
    failures.push(
      `${seam.file}: missing "${seam.marker}" (${seam.description}) — likely lost in an upstream merge`
    );
  }
}

const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
const builderConfig = readFileSync("electron-builder.yml", "utf8");
const releaseMetadata = await import("./release-metadata.mjs").then((m) =>
  m.getReleaseMetadata(packageJson.version)
);
// The legacy fork used `<upstream>-mi.<n>`, the bridge uses
// `<upstream>-mi-stable.<n>`, and GNF uses an independent semantic version.
// All stay valid while an in-flight release branch is repaired; anything else
// (including a bare upstream version) fails.
if (
  !/^(?:\d+\.\d+\.\d+-mi\.\d+|\d+\.\d+\.\d+-mi-stable\.\d+|[0-3]\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/.test(
    packageJson.version ?? ""
  )
) {
  failures.push(
    `package.json: version "${packageJson.version}" does not follow the GNF semantic, legacy -mi, or bridge -mi-stable scheme`
  );
}

const publishChannel = builderConfig.match(
  /^publish:\n(?:  .*\n)*?  channel: (\S+)$/m
)?.[1];
if (publishChannel !== releaseMetadata.channel) {
  failures.push(
    `electron-builder.yml: publish.channel "${publishChannel ?? "(missing)"}" does not match the ${releaseMetadata.channel} channel for ${packageJson.version}`
  );
}

if (failures.length > 0) {
  console.error("Custom seam check failed:\n");
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`Custom seam check passed (${seams.length} seams).`);
