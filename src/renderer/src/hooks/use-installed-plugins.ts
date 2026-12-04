import { useEffect, useState } from "react";

import type { InstalledPlugin } from "@types";

/**
 * The single owner of installed-plugin state in the renderer. Settings pages
 * must not subscribe to `onPluginsUpdated` on their own: two subscriptions can
 * disagree while a toggle is in flight, and Integrations would then show a
 * different provider than the Plugins page.
 */
export const useInstalledPlugins = () => {
  const [plugins, setPlugins] = useState<InstalledPlugin[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let request = 0;

    const refresh = () => {
      const current = ++request;
      void window.electron
        .getPlugins()
        .then((installed) => {
          if (cancelled || current !== request) return;
          setPlugins(installed);
          setLoaded(true);
        })
        .catch(() => {
          if (!cancelled && current === request) setLoaded(true);
        });
    };

    refresh();
    const unsubscribe = window.electron.onPluginsUpdated(refresh);

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return { plugins, loaded };
};
