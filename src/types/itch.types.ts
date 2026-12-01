export type ItchImportPhase =
  | "authenticating"
  | "enumerating"
  | "resolving-installs"
  | "finalizing";

export interface ItchImportProgress {
  providerId: string;
  phase: ItchImportPhase;
  processed: number;
  total: number | null;
}

export interface ItchImportResult {
  added: number;
  updated: number;
  owned: number;
  installed: number;
  skipped?: number;
  usedStoredKey?: boolean;
}
