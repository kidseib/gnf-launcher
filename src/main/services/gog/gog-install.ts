/**
 * GOG install helpers: the shared staged engine with GOG's sentences and the
 * product-id shape GOG uses.
 */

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
