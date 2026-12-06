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
    file: "src/shared/brand.ts",
    marker: "Your games. Finally found.",
    description: "GNF product tagline",
  },
  {
    file: "src/main/branding.ts",
    // The channel follows the version: the beta line published beta.yml under
    // "beta", a plain numeric version reads latest.yml and must say "latest".
    // check-release-channel enforces that pairing; this seam only catches the
    // feed being dropped or left pointing at another project.
    marker: 'channel: "latest"',
    description: "GNF update channel (latest for numeric releases)",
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
    file: "src/main/helpers/protocol-registration.ts",
    marker: "resolveProtocolHandlerTarget",
    description: "stable deep link registration for portable builds",
  },
  {
    file: "src/main/profile-migration.ts",
    marker: "importProfileIntoPortableRoot",
    description: "self-contained portable profile import",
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
    marker: "repo: gnf-launcher",
    description: "fork publish target",
  },
  {
    file: "electron-builder.yml",
    marker: "owner: kidseib",
    description: "fork publish owner",
  },
  {
    file: "src/renderer/src/pages/settings/settings-context-integrations.tsx",
    marker: "listPluginIntegrationProviders",
    description: "manifest-driven provider integration cards",
  },
  {
    file: "src/shared/plugins/integrations.ts",
    marker: "getPluginProviderCredential",
    description: "shared provider credential declaration",
  },
];

const forbiddenSeams = [
  {
    file: "src/renderer/src/pages/settings/settings-context-integrations.tsx",
    marker: "SettingsRecompLauncher",
    description: "legacy hardcoded RecompLauncher panel",
  },
  {
    file: "src/renderer/src/pages/settings/settings-context-integrations.tsx",
    marker: "SettingsItch",
    description: "legacy hardcoded itch.io panel",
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

for (const seam of forbiddenSeams) {
  if (!existsSync(seam.file)) continue;
  if (readFileSync(seam.file, "utf8").includes(seam.marker)) {
    failures.push(
      `${seam.file}: found "${seam.marker}" (${seam.description}) — use the manifest-driven provider card instead`
    );
  }
}

const packageJson = JSON.parse(readFileSync("package.json", "utf8"));
if (failures.length > 0) {
  console.error("Custom seam check failed:\n");
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`Custom seam check passed (${seams.length} seams).`);
