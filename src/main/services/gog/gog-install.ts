/**
 * GOG install helpers: the shared staged engine with GOG's sentences and the
 * product-id shape GOG uses.
 */

import path from "node:path";

import { describeGogError, describeGogErrorCode } from "./gog-api.js";
import {
  installStaged,
  mergeStagedLibrary,
  normalizeStagedRecords,
  uninstallStaged,
  type StagedInstallIo,
  type StagedInstallPlan,
  type StagedInstallProgress,
  type StagedInstallRecord,
  type StagedInstallRecords,
  type StagedInstallSentences,
  type StagedLibraryEntry,
  type StagedLibraryState,
} from "../staged-install/engine.js";

const GOG_OBJECT_ID = /^[1-9]\d{0,19}$/;

/**
 * GOG installs live in one launcher-owned root. The object id is the folder
 * name because it is stable, unique and safe on every filesystem, while the
 * title can be changed by GOG or contain characters Windows refuses.
 */
export const gogInstallDestination = (
  installRoot: string,
  objectId: string
): string => {
  if (!GOG_OBJECT_ID.test(objectId)) {
    throw new Error(describeGogErrorCode("gog/unknown"));
  }
  return path.join(installRoot, objectId);
};

/** True only for a descendant of the managed root, never the root itself. */
export const isGogManagedFolder = (
  installRoot: string,
  folder: string
): boolean => {
  const root = path.resolve(installRoot);
  const target = path.resolve(folder);
  const relative = path.relative(root, target);
  return (
    relative.length > 0 &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
};

/** A record may only describe its own `<root>/<productId>` folder. */
export const isGogInstallFolder = (
  installRoot: string,
  objectId: string,
  folder: string
): boolean => {
  try {
    return (
      path.resolve(folder) ===
      path.resolve(gogInstallDestination(installRoot, objectId))
    );
  } catch {
    return false;
  }
};

export type GogInstallRecord = StagedInstallRecord;
export type GogInstallRecords = StagedInstallRecords;
export type GogInstallProgress = StagedInstallProgress;
export type GogInstallIo = StagedInstallIo;
export type GogLibraryEntry = StagedLibraryEntry;
export type GogLibraryGameState = StagedLibraryState;
export type GogInstallPlanLike = StagedInstallPlan;

const SENTENCES: StagedInstallSentences = {
  "checksum-missing": describeGogErrorCode("gog/checksum-missing"),
  "checksum-mismatch": describeGogErrorCode("gog/checksum-mismatch"),
  "size-mismatch": describeGogErrorCode("gog/checksum-mismatch"),
  "no-executable": describeGogErrorCode("gog/no-executable"),
  "already-installed": describeGogErrorCode("gog/already-installed"),
};

export const normalizeGogInstallRecords = (raw: unknown): GogInstallRecords =>
  normalizeStagedRecords(raw, (key) => /^[1-9]\d{0,19}$/.test(key));

export const installGogGame = (options: {
  plan: GogInstallPlanLike;
  destination: string;
  workDir: string;
  records: GogInstallRecords;
  io: GogInstallIo;
  replace?: boolean;
  onProgress?: (progress: GogInstallProgress) => void;
  now?: () => Date;
}) => installStaged({ ...options, sentences: SENTENCES });

export const uninstallGogGame = (options: {
  objectId: string;
  records: GogInstallRecords;
  io: GogInstallIo;
  restoreFolderTo?: string;
}) => uninstallStaged(options);

export const mergeGogLibrary = (options: {
  owned: Array<{ objectId: string; title: string }>;
  records: GogInstallRecords;
  latestVersions?: Record<string, string | null>;
}) => mergeStagedLibrary(options);

export const describeGogInstallError = (error: unknown) =>
  describeGogError(error);
