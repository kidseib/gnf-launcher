import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Download,
  Grid2X2,
  Library,
  Link2,
  Puzzle,
  Settings2,
  Sparkles,
} from "lucide-react";

import { useInstalledPlugins, useLibrary } from "@renderer/hooks";
import { isGameInstalled } from "@renderer/helpers";
import { summarizeHub, type HubSummaryInput } from "@shared";

type AccountChips = Pick<HubSummaryInput, "gog" | "itch" | "recomplauncher">;

/**
 * Home's hub strip: what the launcher knows about this profile right now, and
 * the shortest path to the four screens a beta tester needs. Every value comes
 * from the app's own state; while the provider read is in flight the chips say
 * so instead of guessing.
 */
export function HomeHub() {
  const navigate = useNavigate();
  const { library } = useLibrary();
  const { plugins, loaded: pluginsLoaded } = useInstalledPlugins();
  const [accounts, setAccounts] = useState<AccountChips | null>(null);

  useEffect(() => {
    let cancelled = false;

    const read = async () => {
      const [gog, itch, recomplauncher] = await Promise.all([
        window.electron.getGogAccountStatus().catch(() => null),
        window.electron.getItchAccountStatus().catch(() => null),
        window.electron.getRecompLauncherAppStatus().catch(() => null),
      ]);

      if (cancelled) return;

      setAccounts({
        gog: gog ? { connected: gog.connected, username: gog.username } : null,
        itch: itch
          ? { connected: itch.connected, username: itch.username }
          : null,
        recomplauncher: recomplauncher
          ? {
              supported: recomplauncher.supported,
              installedVersion: recomplauncher.installedVersion,
            }
          : null,
      });
    };

    void read();

    return () => {
      cancelled = true;
    };
  }, []);

  const summary = useMemo(
    () =>
      summarizeHub({
        libraryCount: library.length,
        installedCount: library.filter(isGameInstalled).length,
        gog: accounts?.gog ?? null,
        itch: accounts?.itch ?? null,
        recomplauncher: accounts?.recomplauncher ?? null,
      }),
    [accounts, library]
  );

  return (
    <section className="home__hub" aria-labelledby="home-hub-title">
      <div className="home__hub-main">
        <span className="home__eyebrow">Your hub</span>
        <h2 id="home-hub-title">
          {summary.games} game{summary.games === 1 ? "" : "s"} in your library
          <span className="home__hub-separator" aria-hidden="true">
            ·
          </span>
          <span className="home__hub-installed">
            {summary.installed} installed
          </span>
        </h2>

        {accounts ? (
          <ul className="home__hub-chips" aria-label="Provider status">
            {summary.chips.map((chip) => (
              <li
                key={chip.id}
                className="home__hub-chip"
                data-state={chip.state}
              >
                <span className="home__hub-chip-dot" aria-hidden="true" />
                <span className="home__hub-chip-label">{chip.label}</span>
                <span className="home__hub-chip-detail">{chip.detail}</span>
              </li>
            ))}
            <li className="home__hub-ready">
              <Sparkles size={12} aria-hidden="true" />
              {summary.readyProviders}/{summary.chips.length} providers ready
            </li>
            {pluginsLoaded && (
              <li className="home__hub-ready home__hub-ready--plugins">
                <Puzzle size={12} aria-hidden="true" />
                {plugins.filter((plugin) => plugin.enabled).length} of{" "}
                {plugins.length} plugins on
              </li>
            )}
          </ul>
        ) : (
          <p className="home__hub-loading">Checking your providers…</p>
        )}
      </div>

      <div className="home__hub-actions">
        <button type="button" onClick={() => navigate("/library")}>
          <Grid2X2 size={15} aria-hidden="true" />
          Library
        </button>
        <button type="button" onClick={() => navigate("/catalogue")}>
          <Library size={15} aria-hidden="true" />
          Catalogue
        </button>
        <button type="button" onClick={() => navigate("/downloads")}>
          <Download size={15} aria-hidden="true" />
          Downloads
        </button>
        <button
          type="button"
          onClick={() => navigate("/settings?tab=integrations")}
        >
          <Link2 size={15} aria-hidden="true" />
          Integrations
        </button>
        <button type="button" onClick={() => navigate("/settings?tab=plugins")}>
          <Puzzle size={15} aria-hidden="true" />
          Plugins
        </button>
        <button type="button" onClick={() => navigate("/settings")}>
          <Settings2 size={15} aria-hidden="true" />
          Settings
        </button>
      </div>
    </section>
  );
}
