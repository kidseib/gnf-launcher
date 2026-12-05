import {
  PLUGIN_VERSION_PATTERN,
  comparePluginVersions,
} from "../../../shared/plugins/manifest.js";
import {
  validateTrustedPluginKey,
  type TrustedPluginKeys,
} from "./plugin-signature.js";

export type PublisherKeyStatus = "active" | "legacy" | "retired";

export interface PublisherKeyDefinition {
  keyId: string;
  publicKeyPem: string;
  status: PublisherKeyStatus;
  /** Last package version this key may sign, inclusive. */
  maxPackageVersion?: string;
}

export interface OfficialPublisher {
  keyId: string;
  publicKeyPem: string;
  status: PublisherKeyStatus;
  maxPackageVersion?: string;
}

const PUBLISHER_KEY_ID_PATTERN = /^[A-Za-z0-9._:-]{1,120}$/;

export const normalizePublisherRing = (
  definitions: readonly PublisherKeyDefinition[]
): OfficialPublisher[] => {
  const seen = new Set<string>();
  const seenKeys = new Set<string>();
  const normalized = definitions.map((definition) => {
    if (
      typeof definition.keyId !== "string" ||
      !PUBLISHER_KEY_ID_PATTERN.test(definition.keyId) ||
      seen.has(definition.keyId)
    ) {
      throw new Error("plugin/publisher-ring-invalid");
    }
    if (
      definition.status !== "active" &&
      definition.status !== "legacy" &&
      definition.status !== "retired"
    ) {
      throw new Error("plugin/publisher-ring-invalid");
    }
    if (
      definition.maxPackageVersion !== undefined &&
      !PLUGIN_VERSION_PATTERN.test(definition.maxPackageVersion)
    ) {
      throw new Error("plugin/publisher-ring-invalid");
    }
    const publicKeyPem = validateTrustedPluginKey(definition.publicKeyPem);
    if (seenKeys.has(publicKeyPem)) {
      throw new Error("plugin/publisher-ring-invalid");
    }
    seen.add(definition.keyId);
    seenKeys.add(publicKeyPem);
    return {
      keyId: definition.keyId,
      publicKeyPem,
      status: definition.status,
      ...(definition.maxPackageVersion
        ? { maxPackageVersion: definition.maxPackageVersion }
        : {}),
    };
  });
  if (
    normalized.filter((publisher) => publisher.status === "active").length > 1
  ) {
    throw new Error("plugin/publisher-ring-invalid");
  }
  return normalized;
};

export const findOfficialPublisher = (
  ring: readonly OfficialPublisher[],
  keyId: string | null
): OfficialPublisher | undefined =>
  keyId ? ring.find((publisher) => publisher.keyId === keyId) : undefined;

export const isTrustedOfficialPublisher = (
  ring: readonly OfficialPublisher[],
  trustedKeys: TrustedPluginKeys,
  keyId: string | null
): boolean => {
  const publisher = findOfficialPublisher(ring, keyId);
  return Boolean(
    publisher && keyId && trustedKeys[keyId] === publisher.publicKeyPem
  );
};

/**
 * Decides whether a package may replace an installed one. The caller has
 * already verified the signature. A key move is allowed only between two
 * official keys for the same plugin, from any older official key to the active
 * key, and only forward. This is the publisher migration gate.
 */
export const assertPublisherInstallAllowed = (input: {
  ring: readonly OfficialPublisher[];
  publisherKeyId: string | null;
  version: string;
  existing: {
    publisherKeyId: string | null;
    version: string;
  } | null;
}): void => {
  const publisher = findOfficialPublisher(input.ring, input.publisherKeyId);
  if (
    publisher?.maxPackageVersion &&
    comparePluginVersions(input.version, publisher.maxPackageVersion) > 0
  ) {
    throw new Error("plugin/publisher-version-cutoff");
  }

  if (!input.existing?.publisherKeyId) {
    // A fresh install may use the active key or an official legacy key that is
    // still inside a declared version cutoff. This keeps packages published
    // before a rotation installable while the index moves to the new key.
    // Retired and uncapped legacy keys cannot start new installs.
    if (
      publisher?.status === "retired" ||
      (publisher?.status === "legacy" && !publisher.maxPackageVersion)
    ) {
      throw new Error("plugin/publisher-not-active");
    }
    return;
  }

  if (input.existing.publisherKeyId === input.publisherKeyId) {
    if (
      publisher &&
      publisher.status !== "active" &&
      comparePluginVersions(input.version, input.existing.version) > 0
    ) {
      throw new Error("plugin/publisher-not-active");
    }
    return;
  }

  const previous = findOfficialPublisher(
    input.ring,
    input.existing.publisherKeyId
  );
  if (!previous || !publisher) {
    throw new Error("plugin/publisher-mismatch");
  }
  if (publisher.status !== "active") {
    throw new Error("plugin/publisher-transition-not-allowed");
  }
  if (comparePluginVersions(input.version, input.existing.version) <= 0) {
    throw new Error("plugin/publisher-transition-not-newer");
  }
};
