/**
 * Home's hub summary: the at-a-glance state of the launcher, computed from the
 * data the renderer already has. It is pure so the renderer only lays it out,
 * and so the wording stays consistent across a signed-out account, a read that
 * failed and a status still in flight.
 */

export type HubProviderId = "gog" | "itch" | "recomplauncher";

export type HubProviderState =
  | "connected"
  | "missing"
  | "loading"
  | "unavailable";

/** A translatable detail; the renderer owns the actual copy. */
export type HubProviderDetail =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "signed_out" }
  | { kind: "connected" }
  | { kind: "username"; value: string }
  | { kind: "not_supported" }
  | { kind: "not_installed" }
  | { kind: "external" }
  | { kind: "version"; value: string };

export interface HubProviderChip {
  id: HubProviderId;
  label: string;
  detail: HubProviderDetail;
  state: HubProviderState;
}

export interface HubAccountInput {
  connected: boolean;
  username: string | null;
}

export interface HubRecompInput {
  supported: boolean;
  installedVersion: string | null;
  /** A copy outside GNF is used; GNF does not manage its files. */
  external?: boolean;
}

export interface HubSummaryInput {
  libraryCount: number;
  installedCount: number;
  /** `undefined` = still loading, `null` = the read failed. */
  gog: HubAccountInput | null | undefined;
  itch: HubAccountInput | null | undefined;
  /** `undefined` = still loading, `null` = the read failed. */
  recomplauncher: HubRecompInput | null | undefined;
}

export interface HubSummary {
  games: number;
  installed: number;
  /** Providers the user can use right now. */
  readyProviders: number;
  /** True until every provider answered one way or the other. */
  checking: boolean;
  chips: HubProviderChip[];
}

const accountChip = (
  id: HubProviderId,
  label: string,
  account: HubAccountInput | null | undefined
): HubProviderChip => {
  if (account === undefined) {
    return { id, label, detail: { kind: "loading" }, state: "loading" };
  }
  if (account === null) {
    // A provider whose status could not be read is not a signed-out one:
    // never tell the user to sign in when the read failed.
    return { id, label, detail: { kind: "unavailable" }, state: "unavailable" };
  }
  if (!account.connected) {
    return { id, label, detail: { kind: "signed_out" }, state: "missing" };
  }

  const username = account.username?.trim();
  return {
    id,
    label,
    detail: username
      ? { kind: "username", value: username }
      : { kind: "connected" },
    state: "connected",
  };
};

const recompChip = (
  recomp: HubRecompInput | null | undefined
): HubProviderChip => {
  const id: HubProviderId = "recomplauncher";
  const label = "RecompLauncher";

  if (recomp === undefined) {
    return { id, label, detail: { kind: "loading" }, state: "loading" };
  }
  if (recomp === null) {
    return { id, label, detail: { kind: "unavailable" }, state: "unavailable" };
  }
  if (!recomp.supported) {
    return { id, label, detail: { kind: "not_supported" }, state: "missing" };
  }
  if (recomp.external) {
    return { id, label, detail: { kind: "external" }, state: "connected" };
  }
  if (!recomp.installedVersion) {
    return { id, label, detail: { kind: "not_installed" }, state: "missing" };
  }

  return {
    id,
    label,
    detail: { kind: "version", value: recomp.installedVersion },
    state: "connected",
  };
};

export const summarizeHub = (input: HubSummaryInput): HubSummary => {
  const chips = [
    accountChip("gog", "GOG", input.gog),
    accountChip("itch", "itch.io", input.itch),
    recompChip(input.recomplauncher),
  ];

  return {
    games: input.libraryCount,
    installed: input.installedCount,
    readyProviders: chips.filter((chip) => chip.state === "connected").length,
    checking: chips.some((chip) => chip.state === "loading"),
    chips,
  };
};
