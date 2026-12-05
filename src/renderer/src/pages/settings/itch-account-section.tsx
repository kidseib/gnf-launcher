import { useCallback, useEffect, useRef, useState } from "react";
import { AlertIcon, CheckCircleFillIcon } from "@primer/octicons-react";
import { Download, Gamepad2, LogOut, RefreshCw, Trash2 } from "lucide-react";

import { Button } from "@renderer/components";
import type { ItchAccountStatus, ItchLibraryGame } from "@types";
import { SettingsIntegrationCard } from "./settings-integration-card";
import "./gog-account-section.scss";

type Busy = {
  objectId: string;
  action: "install" | "update" | "uninstall";
} | null;

const ITCH_API_KEYS_URL = "https://itch.io/user/settings/api-keys";

const cleanError = (cause: unknown) => {
  const message = cause instanceof Error ? cause.message : String(cause);
  return message.replace(/^Error invoking remote method '[^']+': Error: /, "");
};

/** itch has no semver: the upload timestamp is the honest build label. */
const buildLabel = (value: string | null) => {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value.slice(0, 10);
  return parsed.toISOString().slice(0, 10);
};

const stateLabel = (game: ItchLibraryGame) => {
  const installed = buildLabel(game.version);
  if (game.state === "update-available") {
    return `Installed ${installed ?? "?"} · update ${buildLabel(game.latestVersion) ?? "available"}`;
  }
  if (game.installed) return installed ? `Installed ${installed}` : "Installed";
  return "Not installed";
};

export function ItchAccountSection() {
  const [status, setStatus] = useState<ItchAccountStatus | null>(null);
  const [library, setLibrary] = useState<ItchLibraryGame[]>([]);
  const [busy, setBusy] = useState<Busy>(null);
  const [syncing, setSyncing] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [keyEntry, setKeyEntry] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const loadLibrary = useCallback(async () => {
    try {
      setLibrary(await window.electron.getItchLibrary());
    } catch {
      // The card's status line already explains a missing or rejected key.
    }
  }, []);

  useEffect(() => {
    void window.electron
      .getItchAccountStatus()
      .then((next) => {
        setStatus(next);
        if (next.error) setError(next.error);
        if (next.connected) void loadLibrary();
      })
      .catch(() => setError("GNF could not read the itch.io account state."));
  }, [loadLibrary]);

  useEffect(() => {
    if (keyEntry) inputRef.current?.focus();
  }, [keyEntry]);

  const connect = async () => {
    setError(null);
    setNotice(null);
    setConnecting(true);
    try {
      const next = await window.electron.connectItchAccount(apiKey);
      setStatus(next);
      setApiKey("");
      setKeyEntry(false);
      setNotice(
        next.gamesCount !== null
          ? `Connected as ${next.username ?? "your itch.io account"} · ${next.gamesCount} owned game${next.gamesCount === 1 ? "" : "s"}.`
          : `Connected as ${next.username ?? "your itch.io account"}.`
      );
      await loadLibrary();
    } catch (cause) {
      setError(cleanError(cause));
    } finally {
      setConnecting(false);
    }
  };

  const disconnect = async () => {
    setError(null);
    setNotice(null);
    try {
      setStatus(await window.electron.disconnectItchAccount());
      setLibrary([]);
      setKeyEntry(false);
      setApiKey("");
      setNotice("The itch.io API key was removed from this computer.");
    } catch (cause) {
      setError(cleanError(cause));
    }
  };

  const sync = async () => {
    setError(null);
    setNotice(null);
    setSyncing(true);
    try {
      const result = await window.electron.syncItchLibrary();
      setLibrary(result.games);
      setStatus(await window.electron.getItchAccountStatus());
      setNotice(
        result.imported > 0
          ? `${result.imported} itch.io game${result.imported === 1 ? "" : "s"} synced into your library.`
          : "Your itch.io library is already up to date."
      );
    } catch (cause) {
      setError(cleanError(cause));
    } finally {
      setSyncing(false);
    }
  };

  const runAction = async (
    game: ItchLibraryGame,
    action: "install" | "update" | "uninstall"
  ) => {
    setError(null);
    setNotice(null);
    setBusy({ objectId: game.objectId, action });
    try {
      const next =
        action === "install"
          ? await window.electron.installItchGame(game.objectId)
          : action === "update"
            ? await window.electron.updateItchGame(game.objectId)
            : await window.electron.uninstallItchGame(game.objectId);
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
  const ownedCount = status?.gamesCount ?? library.length;
  const statusText = !status
    ? "Checking…"
    : connected
      ? `Connected as ${status.username ?? "your itch.io account"}`
      : "Not connected";

  return (
    <SettingsIntegrationCard
      title="itch.io"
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
        ) : (
          <Button
            type="button"
            theme="outline"
            onClick={() => {
              setError(null);
              setNotice(null);
              setKeyEntry(true);
              void window.electron.openExternal(ITCH_API_KEYS_URL);
            }}
          >
            <Download size={16} /> Connect itch.io
          </Button>
        )
      }
    >
      <div className="gog-account itch-account">
        <p className="gog-account__copy">
          One step: open itch.io, create an API key, paste it here once. GNF
          keeps it encrypted on this computer, imports the games you own and
          installs them itself: it downloads the upload itch.io signs for you,
          checks its size, then unpacks it into your GNF library folder.
        </p>

        {keyEntry && !connected && (
          <div className="gog-account__signin">
            <p className="gog-account__copy">
              itch.io is open in your browser. Create a key, copy it, and paste
              it below.
            </p>
            <div className="gog-account__signin-row">
              <input
                ref={inputRef}
                className="gog-account__input"
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder="Paste your itch.io API key"
                spellCheck={false}
                aria-label="itch.io API key"
                type="password"
              />
              <Button
                type="button"
                theme="primary"
                disabled={connecting || apiKey.trim().length === 0}
                onClick={() => void connect()}
              >
                {connecting ? "Checking…" : "Connect"}
              </Button>
              <Button
                type="button"
                theme="outline"
                onClick={() => {
                  setKeyEntry(false);
                  setApiKey("");
                }}
              >
                Cancel
              </Button>
            </div>
            <button
              type="button"
              className="gog-account__link"
              onClick={() =>
                void window.electron.openExternal(ITCH_API_KEYS_URL)
              }
            >
              Open the itch.io API keys page again
            </button>
          </div>
        )}

        {error && (
          <p className="gog-account__error" role="alert">
            <AlertIcon size={14} /> {error}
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
              <dd>{ownedCount}</dd>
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
              <LogOut size={13} /> Disconnect itch.io
            </button>
          </div>
        )}
      </div>
    </SettingsIntegrationCard>
  );
}
