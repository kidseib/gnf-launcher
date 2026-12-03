import { createPublicKey, verify } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

import type { PluginTrust } from "../../../shared/plugins/types.js";

export interface PluginSignatureFile {
  algorithm: "ed25519";
  keyId: string;
  signature: string;
}

export type TrustedPluginKeys = Record<string, string>;

/** Normalizes and validates a publisher public key before it is trusted. */
export const validateTrustedPluginKey = (publicKey: string): string => {
  const normalized = publicKey.trim();
  if (normalized.length === 0 || normalized.length > 4096) {
    throw new Error("plugin/trusted-key-invalid");
  }
  let key: ReturnType<typeof createPublicKey>;
  try {
    key = createPublicKey(normalized);
  } catch {
    throw new Error("plugin/trusted-key-invalid");
  }
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error("plugin/trusted-key-not-ed25519");
  }
  return normalized;
};

export const readTrustedPluginKeys = async (
  filePath: string
): Promise<TrustedPluginKeys> => {
  try {
    const parsed = JSON.parse(await fs.readFile(filePath, "utf8")) as unknown;
    if (typeof parsed !== "object" || parsed === null) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] =>
          typeof entry[0] === "string" && typeof entry[1] === "string"
      )
    );
  } catch {
    return {};
  }
};

/**
 * A present signature must be valid; an invalid one is never silently treated
 * as an unsigned package. Only absence of a signature yields "unsigned".
 */
export const verifyPluginPackage = async (
  packageDirectory: string,
  digest: string,
  trustedKeys: TrustedPluginKeys
): Promise<{ trust: PluginTrust; keyId: string | null }> => {
  let raw: string;
  try {
    raw = await fs.readFile(
      path.join(packageDirectory, "signature.json"),
      "utf8"
    );
  } catch {
    return { trust: "unsigned", keyId: null };
  }

  let signature: PluginSignatureFile;
  try {
    const parsed = JSON.parse(raw) as Partial<PluginSignatureFile>;
    if (
      parsed.algorithm !== "ed25519" ||
      typeof parsed.keyId !== "string" ||
      typeof parsed.signature !== "string"
    ) {
      throw new Error("invalid");
    }
    signature = parsed as PluginSignatureFile;
  } catch {
    throw new Error("plugin/signature-invalid");
  }

  const publicKey = trustedKeys[signature.keyId];
  if (!publicKey) return { trust: "unsigned", keyId: signature.keyId };

  const signatureBytes = Buffer.from(signature.signature, "base64");
  if (signatureBytes.length === 0) throw new Error("plugin/signature-invalid");

  const valid = verify(
    null,
    Buffer.from(digest, "hex"),
    createPublicKey(publicKey),
    signatureBytes
  );
  if (!valid) throw new Error("plugin/signature-invalid");

  return { trust: "verified", keyId: signature.keyId };
};
