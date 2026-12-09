import { useCallback, useEffect, useState } from "react";
import { AlertIcon, CheckCircleFillIcon } from "@primer/octicons-react";
import { Download, Gamepad2, LogOut, RefreshCw, Trash2 } from "lucide-react";

import { Button } from "@renderer/components";
import type { GogAccountStatus, GogLibraryGame } from "@types";
import { SettingsIntegrationCard } from "./settings-integration-card";
import "./gog-account-section.scss";

type Busy = {
  objectId: string;
  action: "install" | "update" | "uninstall";
} | null;

const cleanError = (cause: unknown) => {
  const message = cause instanceof Error ? cause.message : String(cause);
  return message.replace(/^Error invoking remote method '[^']+': Error: /, "");
};

const stateLabel = (game: GogLibraryGame) => {
  if (game.state === "update-available") {
    return `v${game.version ?? "?"} · update v${game.latestVersion ?? "?"}`;
  }
  if (game.installed)
    return `Installed${game.version ? ` v${game.version}` : ""}`;
  return "Not installed";
};

export function GogAccountSection() {
  const [status, setStatus] = useState<GogAccountStatus | null>(null);
  const [library, setLibrary] = useState<GogLibraryGame[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [syncing, setSyncing] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadLibrary = useCallback(async () => {
    try {
      setLibrary(await window.electron.getGogLibrary());
      return true;
    } catch (cause) {
      // An empty list under a "Connected" heading would look like an account
      // that owns no games. Surface the failed read instead; Sync retries it,
      // and let the status card reflect an expired session this read revealed.
      setError(cleanError(cause));
      try {
        setStatus(await window.electron.getGogAccountStatus());
      } catch {
        // The library error already explains the failure.
      }
      return false;
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    // Retry must be able to clear a previous read's red error.
    setError(null);
    try {
      const next = await window.electron.getGogAccountStatus();
      setStatus(next);
      if (next.error) setError(next.error);
      if (next.connected) void loadLibrary();
      return next;
    } catch (cause) {
      setError(cleanError(cause));
      return null;
    }
  }, [loadLibrary]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  // The sign-in window closes GOG's exchange in the main process; this is how
  // the card learns whether GNF linked the account or needs a retry.
  useEffect(
    () =>
      window.electron.onGogSignInFinished(async (result) => {
        setSigningIn(false);
        setCode("");
        if (!result.ok) {
          if (result.cancelled) {
            setError(null);
            setNotice("Sign-in cancelled. Nothing was changed.");
            return;
          }
          setError(result.message);
          return;
        }
        const next = await refreshStatus();
        if (next?.connected) {
          setNotice(
            result.libraryImportFailed
              ? `Connected as ${next.username ?? "your GOG account"}, but GNF could not add your GOG games automatically. Use Sync to retry.`
              : `Connected as ${next.username ?? "your GOG account"}. GOG is adding your games to your Library.`
          );
        }
      }),
    [refreshStatus]
  );

  const signIn = async () => {
    setError(null);
    setNotice(null);
    // Mark the panel before the call: a window that fails or is cancelled
    // immediately can report back before the invoke resolves, and a later
    // `setSigningIn(true)` would hide that outcome again.
    setSigningIn(true);
    try {
      await window.electron.startGogSignIn();
    } catch (cause) {
      setSigningIn(false);
      setError(cleanError(cause));
    }
  };

  const finishSignIn = async () => {
    setError(null);
    setNotice(null);
    try {
      const next = await window.electron.completeGogSignIn(code);
      setStatus(next);
      setSigningIn(false);
      setCode("");
      setNotice(`Connected as ${next.username ?? "your GOG account"}.`);
      await loadLibrary();
    } catch (cause) {
      setError(cleanError(cause));
    }
  };

  const disconnect = async () => {
    setError(null);
    setNotice(null);
    try {
      setStatus(await window.electron.signOutGog());
      setLibrary([]);
      setSigningIn(false);
      setNotice("GOG credentials were removed from this computer.");
    } catch (cause) {
      setError(cleanError(cause));
    }
  };

  const sync = async () => {
    setError(null);
    setNotice(null);
    setSyncing(true);
    const recovered = await refreshStatus();
    if (recovered && !recovered.connected) {
      setSyncing(false);
      return;
    }
    try {
      const result = await window.electron.syncGogLibrary();
      setLibrary(result.games);
      setStatus(await window.electron.getGogAccountStatus());
      setNotice(
        result.imported > 0
          ? `${result.imported} GOG game${result.imported === 1 ? "" : "s"} synced into your library.`
          : "Your GOG library is already up to date."
      );
    } catch (cause) {
      setError(cleanError(cause));
      // A Sync can be the read that discovers a rejected session. Refresh the
      // heading from the main process so it cannot keep saying Connected.
      try {
        setStatus(await window.electron.getGogAccountStatus());
      } catch {
        // The sync error already explains the failure.
      }
    } finally {
      setSyncing(false);
    }
  };

  const runAction = async (
    game: GogLibraryGame,
    action: "install" | "update" | "uninstall"
  ) => {
    setError(null);
    setNotice(null);
    setBusy({ objectId: game.objectId, action });
    try {
      const next =
        action === "install"
          ? await window.electron.installGogGame(game.objectId)
          : action === "update"
            ? await window.electron.updateGogGame(game.objectId)
            : await window.electron.uninstallGogGame(game.objectId);
      setLibrary(next);
      setNotice(
        action === "install"
          ? `${game.title} is installed.`
          : action === "update"
            ? `${game.title} was updated.`
            : `${game.title} was uninstalled.`
      );
    } catch (cause) {
      setError(cleanError(cause));
    } finally {
      setBusy(null);
    }
  };

  const connected = Boolean(status?.connected);
  const accountState = status?.state ?? "signed-out";
  const statusText = !status
    ? "Checking…"
    : accountState === "connected"
      ? `Connected as ${status.username ?? "your GOG account"}`
      : accountState === "expired"
        ? "Session expired — sign in again"
        : accountState === "error"
          ? "GOG could not be reached"
          : "Not connected";

  return (
    <SettingsIntegrationCard
      title="GOG"
      logo={<Gamepad2 size={20} />}
      status={statusText}
      statusTone={!status ? "neutral" : connected ? "success" : "warning"}
      loading={!status && !error}
      actions={
        connected ? (
          <Button
            type="button"
            theme="outline"
            disabled={syncing}
            onClick={() => void sync()}
          >
            <RefreshCw size={14} /> Sync library
          </Button>
        ) : accountState === "error" ? (
          <Button
            type="button"
            theme="outline"
            onClick={() => void refreshStatus()}
          >
            <RefreshCw size={14} /> Retry
          </Button>
        ) : (
          <Button type="button" theme="outline" onClick={() => void signIn()}>
            <Download size={16} /> Sign in
          </Button>
        )
      }
    >
      <div className="gog-account">
        <p className="gog-account__copy">
          GNF signs in with your own GOG account, imports the games you own and
          installs them itself: it downloads GOG&apos;s build, checks the
          SHA-256 GOG publishes, then unpacks it into GNF&apos;s managed GOG
          folder. Tokens stay encrypted on this computer and never appear in
          logs.
        </p>

        {signingIn && (
          <div className="gog-account__signin">
            <p className="gog-account__copy">
              GNF opened GOG&apos;s sign-in window. Finish signing in there and
              GNF links the account by itself, imports your games and returns
              here. Keep the sign-in inside GNF; GOG&apos;s own return page
              cannot hand a code back to a normal browser tab.
            </p>
            <div className="gog-account__signin-row">
              <input
                className="gog-account__input"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                placeholder="Advanced: paste GOG's return URL"
                spellCheck={false}
                aria-label="GOG sign-in code or return URL"
              />
              <Button
                type="button"
                theme="primary"
                disabled={code.trim().length === 0}
                onClick={() => void finishSignIn()}
              >
                Finish sign-in
              </Button>
              <Button
                type="button"
                theme="outline"
                onClick={() => {
                  void window.electron.cancelGogSignIn();
                }}
              >
                Cancel
              </Button>
            </div>
            <button
              type="button"
              className="gog-account__link"
              onClick={() => void signIn()}
            >
              Reopen the sign-in window
            </button>
          </div>
        )}

        {error && (
          <p className="gog-account__error" role="alert">
            <AlertIcon size={14} /> {error}
          </p>
        )}

        {!error && status?.error && (
          <p className="gog-account__error" role="alert">
            <AlertIcon size={14} /> {status.error}
          </p>
        )}

        {!error && notice && (
          <p className="gog-account__notice" role="status">
            <CheckCircleFillIcon size={14} /> {notice}
          </p>
        )}

        {status && connected && (
          <dl className="gog-account__facts">
            <div>
              <dt>Owned games</dt>
              <dd>{status.libraryCount ?? library.length ?? 0}</dd>
            </div>
            <div>
              <dt>Last synced</dt>
              <dd>
                {status.lastSyncedAt
                  ? new Date(status.lastSyncedAt).toLocaleString()
                  : "Never"}
              </dd>
            </div>
          </dl>
        )}

        {status && connected && library.length > 0 && (
          <ul className="gog-account__games">
            {library.map((game) => {
              const running = busy?.objectId === game.objectId;
              return (
                <li key={game.objectId} className="gog-account__game">
                  <span className="gog-account__game-title">{game.title}</span>
                  <span className="gog-account__game-state">
                    {stateLabel(game)}
                  </span>
                  <span className="gog-account__game-actions">
                    {game.installed ? (
                      <>
                        {game.state === "update-available" && (
                          <Button
                            type="button"
                            theme="outline"
                            disabled={Boolean(busy)}
                            onClick={() => void runAction(game, "update")}
                          >
                            <RefreshCw size={13} />{" "}
                            {running && busy?.action === "update"
                              ? "Updating…"
                              : "Update"}
                          </Button>
                        )}
                        <Button
                          type="button"
                          theme="outline"
                          disabled={Boolean(busy)}
                          onClick={() => void runAction(game, "uninstall")}
                        >
                          <Trash2 size={13} />{" "}
                          {running && busy?.action === "uninstall"
                            ? "Removing…"
                            : "Uninstall"}
                        </Button>
                      </>
                    ) : (
                      <Button
                        type="button"
                        theme="outline"
                        disabled={Boolean(busy)}
                        onClick={() => void runAction(game, "install")}
                      >
                        <Download size={13} />{" "}
                        {running && busy?.action === "install"
                          ? "Installing…"
                          : "Install"}
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        {status && connected && (
          <div className="gog-account__actions">
            <button
              type="button"
              className="gog-account__link gog-account__link--danger"
              onClick={() => void disconnect()}
            >
              <LogOut size={13} /> Disconnect GOG
            </button>
          </div>
        )}
      </div>
    </SettingsIntegrationCard>
  );
}
