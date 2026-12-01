import { safeStorage } from "electron";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

import { SystemPath } from "@main/services/system-path";

const credentialFile = () =>
  path.join(SystemPath.getPath("userData"), "credentials", "itch-api-key.bin");

const assertSecureStorage = () => {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("itch/secure-storage-unavailable");
  }
};

export const hasStoredItchApiKey = (): boolean => {
  try {
    return (
      fs.existsSync(credentialFile()) && safeStorage.isEncryptionAvailable()
    );
  } catch {
    return false;
  }
};

export const readStoredItchApiKey = (): string | null => {
  if (!hasStoredItchApiKey()) return null;
  try {
    return safeStorage.decryptString(fs.readFileSync(credentialFile()));
  } catch {
    return null;
  }
};

export const storeItchApiKey = async (apiKey: string): Promise<void> => {
  assertSecureStorage();
  const target = credentialFile();
  await fsp.mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.tmp`;
  await fsp.writeFile(temporary, safeStorage.encryptString(apiKey));
  await fsp.rename(temporary, target);
};

export const clearStoredItchApiKey = async (): Promise<void> => {
  await fsp.rm(credentialFile(), { force: true });
};
