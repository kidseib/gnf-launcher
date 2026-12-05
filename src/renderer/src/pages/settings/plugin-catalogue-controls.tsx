import { useCallback, useEffect, useState } from "react";
import { Button } from "@renderer/components";
import { useLibrary } from "@renderer/hooks";
import type { PluginIntegrationProvider } from "@shared";
import type { PluginProviderCatalogue, PluginProviderProgress } from "@types";

const PAGE_SIZE = 25;

/**
 * One-step setup for the credentials GNF knows how to obtain. Anything without
 * an entry keeps the plain field, so a third-party provider is never forced
 * into a flow it does not have.
 */
const CREDENTIAL_SETUP: Record<
  string,
  { url: string; action: string; steps: string[] }
> = {
  "itch-api-key": {
    url: "https://itch.io/user/settings/api-keys",
    action: "Open itch.io API keys",
    steps: [
      "Open your itch.io API keys and create a new key.",
      "Paste the key below and keep “Remember” ticked so GNF can refresh your library later.",
      "Import your library — owned games are added and Butler installs stay in sync.",
    ],
  },
};

// Providers report failures with codes; setup turns them into something a
// person can act on instead of leaving the raw code on screen.
const explainError = (message: string) => {
  if (message.includes("itch/not-authenticated")) {
    return "itch.io did not accept that key. Create a new one with the button above and paste it again.";
  }
  if (message.includes("plugin/provider-credential-not-declared")) {
    return "This provider does not accept a key from GNF.";
  }
  if (message.includes("plugin/secure-storage-unavailable")) {
    return "GNF cannot reach the operating system's encrypted storage, so the key cannot be saved.";
  }
  return message;
};

type KeyState = "unknown" | "saved" | "legacy" | "none";

export function PluginCatalogueControls({
  provider,
}: Readonly<{ provider: PluginIntegrationProvider }>) {
  const { updateLibrary } = useLibrary();
  const { pluginId, providerId, credential } = provider;
  const [operation, setOperation] = useState<"browse" | "import" | null>(null);
  const [secret, setSecret] = useState("");
  const [forgetting, setForgetting] = useState(false);
  const busy = Boolean(operation) || forgetting;
  const [remember, setRemember] = useState(Boolean(credential));
  const [progress, setProgress] = useState<PluginProviderProgress>();
  const [catalogue, setCatalogue] = useState<PluginProviderCatalogue>();
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [keyState, setKeyState] = useState<KeyState>("unknown");
  const setup = credential ? CREDENTIAL_SETUP[credential.key] : undefined;

  const refreshKeyState = useCallback(async () => {
    if (!credential) return;
    const saved = await window.electron
      .hasPluginProviderCredential(pluginId, providerId)
      .catch(() => false);
    if (saved) {
      setKeyState("saved");
      return;
    }
    // Profiles upgraded from a pre-plugin build keep their key in the older
    // credential file, which the native itch path still reads.
    const legacy =
      credential.key === "itch-api-key" &&
      (await window.electron.hasStoredItchApiKey().catch(() => false));
    setKeyState(legacy ? "legacy" : "none");
  }, [credential, pluginId, providerId]);

  useEffect(() => {
    void refreshKeyState();
  }, [refreshKeyState]);

  useEffect(
    () =>
      window.electron.onPluginProviderProgress((event) => {
        if (event.pluginId === pluginId && event.providerId === providerId) {
          setProgress(event);
        }
      }),
    [pluginId, providerId]
  );

  async function run(mode: "browse" | "import") {
    setOperation(mode);
    setStatus("");
    setError("");
    setProgress(undefined);
    const input =
      credential && secret.trim()
        ? { key: credential.key, value: secret.trim(), persist: remember }
        : undefined;

    try {
      if (mode === "browse") {
        const result = await window.electron.browsePluginProvider(
          pluginId,
          providerId,
          input
        );
        setCatalogue(result);
        setPage(0);
      } else {
        const result = await window.electron.importPluginProvider(
          pluginId,
          providerId,
          input
        );
        await updateLibrary();
        setStatus(
          `Added ${result.added}, refreshed ${result.updated}, skipped ${result.skipped}.`
        );
      }
      if (input?.persist) setSecret("");
      await refreshKeyState();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (/plugin\/(cancelled|host-stopped)/.test(message)) {
        setStatus("Operation cancelled.");
      } else {
        setError(
          explainError(
            message.replace(
              /^Error invoking remote method '[^']+': Error: /,
              ""
            )
          )
        );
      }
    } finally {
      setOperation(null);
    }
  }

  async function forget() {
    setForgetting(true);
    setError("");
    setStatus("");
    try {
      await window.electron.forgetPluginProviderCredential(
        pluginId,
        providerId
      );
      if (credential?.key === "itch-api-key") {
        await window.electron.clearStoredItchApiKey().catch(() => undefined);
      }
      setSecret("");
      setCatalogue(undefined);
      setRemember(Boolean(credential));
      setStatus("Saved key cleared.");
      await refreshKeyState();
    } catch {
      setError("The saved key could not be cleared.");
    } finally {
      setForgetting(false);
    }
  }

  const games = catalogue?.games.slice(
    page * PAGE_SIZE,
    (page + 1) * PAGE_SIZE
  );

  const keySummary =
    keyState === "saved"
      ? "A key is saved in the encrypted vault."
      : keyState === "legacy"
        ? "Using a key saved by an earlier GNF version."
        : keyState === "none"
          ? "No key saved yet."
          : "";

  return (
    <div className="plugin-catalogue-controls">
      {credential && (
        <fieldset disabled={busy}>
          <legend>{credential.label}</legend>
          <p className="plugin-catalogue-controls__key-state" role="status">
            {keySummary}
          </p>
          {setup && keyState !== "saved" && (
            <ol className="plugin-catalogue-controls__steps">
              {setup.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
          <div className="plugin-catalogue-controls__key-actions">
            {setup && (
              <Button
                type="button"
                theme="outline"
                disabled={busy}
                onClick={() =>
                  void window.electron.openExternal(setup.url).catch(() => {
                    setError("The browser could not be opened.");
                  })
                }
              >
                {setup.action}
              </Button>
            )}
            {keyState !== "none" && keyState !== "unknown" && (
              <Button
                type="button"
                theme="outline"
                disabled={busy}
                onClick={() => void forget()}
              >
                Forget saved key
              </Button>
            )}
          </div>
          <input
            aria-label={credential.label}
            type="password"
            autoComplete="off"
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
            placeholder={
              keyState === "saved" || keyState === "legacy"
                ? "Paste a new key to replace the saved one"
                : "Paste your key"
            }
          />
          <label>
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
            />
            Remember this key in the encrypted vault
          </label>
        </fieldset>
      )}
      <div className="plugin-catalogue-controls__actions">
        {provider.catalogue && (
          <Button
            type="button"
            theme="outline"
            disabled={busy}
            onClick={() => void run("browse")}
          >
            Browse catalogue
          </Button>
        )}
        <Button
          type="button"
          theme="outline"
          disabled={busy}
          onClick={() => void run("import")}
        >
          Import library
        </Button>
        {operation && (
          <Button
            type="button"
            theme="outline"
            onClick={() => {
              void window.electron
                .cancelPluginProviderOperation(pluginId, providerId)
                .catch(() => undefined);
            }}
          >
            Cancel
          </Button>
        )}
      </div>
      {operation && (
        <p role="status">
          {progress?.phase === "metadata"
            ? "Loading game metadata"
            : "Reading owned games"}
          {progress &&
            ` · ${progress.processed}${progress.total === null ? "" : ` / ${progress.total}`}`}
        </p>
      )}
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
      {catalogue && (
        <>
          <p>
            {catalogue.games.length} games
            {catalogue.skipped > 0 &&
              ` · ${catalogue.skipped} could not be loaded`}
          </p>
          <ul className="plugin-catalogue-controls__games">
            {games?.map((game) => (
              <li key={game.objectId}>
                {game.title}
                {game.installed && " · installed"}
                {game.description && <p>{game.description}</p>}
                {game.tags && game.tags.length > 0 && (
                  <p>{game.tags.join(" · ")}</p>
                )}
              </li>
            ))}
          </ul>
          {catalogue.games.length > PAGE_SIZE && (
            <div className="plugin-catalogue-controls__actions">
              <Button
                type="button"
                theme="outline"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                Previous
              </Button>
              <Button
                type="button"
                theme="outline"
                disabled={(page + 1) * PAGE_SIZE >= catalogue.games.length}
                onClick={() => setPage(page + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
