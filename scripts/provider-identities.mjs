/**
 * Approved provider source identities.
 *
 * The signing workflow takes a provider directory name, so a swapped source
 * directory could otherwise produce a correctly signed package with the wrong
 * plugin id or an unreviewed version. Update this table deliberately when a
 * provider release changes; signing fails closed until it matches.
 */
export const PROVIDER_IDENTITIES = Object.freeze({
  "sync-provider": Object.freeze({
    id: "gg.gamesnotfound.sync",
    version: "1.0.0",
  }),
  "recomplauncher-provider": Object.freeze({
    id: "gg.gamesnotfound.recomplauncher",
    version: "1.0.3",
  }),
  "gog-provider": Object.freeze({
    id: "gg.gamesnotfound.gog",
    version: "0.2.0",
  }),
  "itch-provider": Object.freeze({
    id: "org.hydra.itch",
    version: "1.0.1",
  }),
});

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export const assertProviderManifest = (provider, manifest) => {
  const expected = PROVIDER_IDENTITIES[provider];
  if (!expected) {
    throw new Error(`unknown provider source: ${provider}`);
  }
  if (!manifest || manifest.id !== expected.id) {
    throw new Error(
      `${provider} manifest id ${JSON.stringify(manifest?.id)} does not match approved ${expected.id}`
    );
  }
  if (manifest.version !== expected.version) {
    throw new Error(
      `${provider} manifest version ${JSON.stringify(manifest?.version)} does not match approved ${expected.version}`
    );
  }
  if (!SEMVER.test(manifest.version)) {
    throw new Error(`${provider} manifest version is not semver`);
  }
  return expected;
};
