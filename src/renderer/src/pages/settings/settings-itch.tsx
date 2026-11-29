import { useState } from "react";
import { Button, TextField } from "@renderer/components";
import { useLibrary } from "@renderer/hooks";

export function SettingsItch() {
  const { updateLibrary } = useLibrary();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");

  const importLibrary = async () => {
    setBusy(true);
    setStatus("");
    setKey("");
    try {
      const result = await window.electron.importItchLibrary(key);
      if (result) {
        await updateLibrary();
        setStatus(
          `Added ${result.added} of ${result.owned} owned itch.io games.`
        );
      }
    } catch {
      setStatus(
        "Import failed. Check the itch.io key, Butler executable, and connection."
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h3>itch.io</h3>
      <p>
        Import owned games with an itch.io API key and the official Butler
        executable. Games open in the itch.io desktop app.
      </p>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void importLibrary();
        }}
      >
        <TextField
          label="itch.io API key"
          type="password"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          disabled={busy}
          autoComplete="off"
        />
        <Button type="submit" disabled={!key.trim() || busy}>
          {busy ? "Importing..." : "Import itch.io library"}
        </Button>
      </form>
      {status && <p role="status">{status}</p>}
    </section>
  );
}
