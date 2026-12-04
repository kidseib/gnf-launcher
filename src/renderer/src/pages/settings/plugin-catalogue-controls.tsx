import { useEffect, useState } from "react";
import { Button } from "@renderer/components";
import { useLibrary } from "@renderer/hooks";
import type { PluginIntegrationProvider } from "@shared";
import type { PluginProviderCatalogue, PluginProviderProgress } from "@types";

const PAGE_SIZE = 25;

export function PluginCatalogueControls({
  provider,
}: Readonly<{ provider: PluginIntegrationProvider }>) {
  const { updateLibrary } = useLibrary();
  const { pluginId, providerId, credential } = provider;
  const [operation, setOperation] = useState<"browse" | "import" | null>(null);
  const [secret, setSecret] = useState("");
  const [forgetting, setForgetting] = useState(false);
  const busy = Boolean(operation) || forgetting;
  const [remember, setRemember] = useState(false);
  const [progress, setProgress] = useState<PluginProviderProgress>();
  const [catalogue, setCatalogue] = useState<PluginProviderCatalogue>();
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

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
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (/plugin\/(cancelled|host-stopped)/.test(message)) {
        setStatus("Operation cancelled.");
      } else {
        setError(
          message.replace(/^Error invoking remote method '[^']+': Error: /, "")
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
      setSecret("");
      setCatalogue(undefined);
      setRemember(false);
      setStatus("Saved credential cleared.");
    } catch {
      setError("The saved credential could not be cleared.");
    } finally {
      setForgetting(false);
    }
  }

  const games = catalogue?.games.slice(
    page * PAGE_SIZE,
    (page + 1) * PAGE_SIZE
  );

  return (
    <div className="plugin-catalogue-controls">
      {credential && (
        <fieldset disabled={busy}>
          <legend>{credential.label}</legend>
          {credential.help && <p>{credential.help}</p>}
          <input
            aria-label={credential.label}
            type="password"
            autoComplete="off"
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
            placeholder="Use a saved credential or enter a new one"
          />
          <label>
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
            />
            Remember a new credential in the encrypted vault
          </label>
          <div>
            <Button
              type="button"
              theme="outline"
              disabled={busy}
              onClick={() => void forget()}
            >
              Forget saved credential
            </Button>
          </div>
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
