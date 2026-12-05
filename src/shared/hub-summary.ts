/**
 * Home's hub summary: the at-a-glance state of the launcher, computed from the
 * data the renderer already has. It is pure so the renderer only lays it out,
 * and so the wording is covered by tests instead of screen-scraping.
 */

export type HubProviderId = "gog" | "itch" | "recomplauncher";

export type HubProviderState = "connected" | "ready" | "missing";

export interface HubProviderChip {
  id: HubProviderId;
  label: string;
  /** Short, always-truthful state. Never a raw error code or a token. */
  detail: string;
  state: HubProviderState;
}

export interface HubAccountInput {
  connected: boolean;
  username: string | null;
}

export interface HubRecompInput {
  supported: boolean;
  installedVersion: string | null;
}

export interface HubSummaryInput {
  libraryCount: number;
  installedCount: number;
  gog: HubAccountInput | null;
  itch: HubAccountInput | null;
  recomplauncher: HubRecompInput | null;
}

export interface HubSummary {
  games: number;
  installed: number;
  /** Providers the user can use right now. */
  readyProviders: number;
  chips: HubProviderChip[];
}

const accountChip = (
  id: HubProviderId,
  label: string,
  account: HubAccountInput | null,
  missingDetail: string
): HubProviderChip => {
  if (account === null) {
    // A provider whose status could not be read is not the same as a
    // signed-out one: never tell the user to sign in when the read failed.
    return { id, label, detail: "Unavailable", state: "missing" };
  }
  if (!account.connected) {
    return { id, label, detail: missingDetail, state: "missing" };
  }
  return {
    id,
    label,
    detail: account.username?.trim() || "Connected",
    state: "connected",
  };
};

const count = (value: number) =>
  Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

export const summarizeHub = (input: HubSummaryInput): HubSummary => {
  const chips: HubProviderChip[] = [
    accountChip("gog", "GOG", input.gog, "Sign in"),
    accountChip("itch", "itch.io", input.itch, "Connect"),
  ];

  const recomp = input.recomplauncher;
  chips.push({
    id: "recomplauncher",
    label: "RecompLauncher",
    detail: !recomp
      ? "Unavailable"
      : !recomp.supported
        ? "Not supported here"
        : recomp.installedVersion
          ? `v${recomp.installedVersion}`
          : "Not installed",
    state: recomp?.installedVersion ? "connected" : "missing",
  });

  return {
    games: count(input.libraryCount),
    installed: count(input.installedCount),
    readyProviders: chips.filter((chip) => chip.state === "connected").length,
    chips,
  };
};
