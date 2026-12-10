import "./mock-electron";

import "@fontsource/noto-sans/400.css";
import "@fontsource/noto-sans/500.css";
import "@fontsource/noto-sans/700.css";
import "@fontsource/space-grotesk/700.css";
import "react-loading-skeleton/dist/skeleton.css";
import "react-tooltip/dist/react-tooltip.css";

import i18n from "i18next";
import React from "react";
import ReactDOM from "react-dom/client";
import { initReactI18next } from "react-i18next";
import { Provider } from "react-redux";
import { HashRouter, Route, Routes } from "react-router-dom";

import resources from "@locales";
import { CollectionContextMenuProvider } from "@renderer/context";
import { GameOptionsModalProvider } from "@renderer/context/game-options-modal/game-options-modal.context";
import Achievements from "@renderer/pages/achievements/achievements";
import Catalogue from "@renderer/pages/catalogue/catalogue";
import Downloads from "@renderer/pages/downloads/downloads";
import Home from "@renderer/pages/home/home";
import Library from "@renderer/pages/library/library";
import Settings from "@renderer/pages/settings/settings";
import { store } from "@renderer/store";
import { setLastPacket } from "@renderer/features";

import { App } from "@renderer/app";
import { SaveSyncSection } from "@renderer/pages/game-details/modals/game-options-modal/save-sync-section";

import "./visual-qa.scss";

function SaveSyncFixture() {
  return (
    <main className="qa-save-sync-page">
      <div className="qa-save-sync-panel">
        <SaveSyncSection
          game={{
            shop: "steam",
            objectId: "1091500",
            title: "Cyberpunk 2077",
            freeSaveSyncEnabled: true,
          }}
        />
      </div>
    </main>
  );
}

await i18n.use(initReactI18next).init({
  resources,
  lng: "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

document.documentElement.lang = "en";

if (location.search.includes("qa-downloads=active")) {
  const speedsMegabytes = [4.2, 5.4, 6.1, 5.8, 7.2, 6.8, 7.6, 7.1, 8.4, 7.9];
  speedsMegabytes.forEach((speed, index) => {
    window.setTimeout(
      () => {
        store.dispatch(
          setLastPacket({
            downloadSpeed: Math.round(speed * 1_000_000),
            timeRemaining: 8 * 60 * 1000,
            numPeers: 18,
            numSeeds: 42,
            isDownloadingMetadata: false,
            isCheckingFiles: false,
            progress: 0.63 + index * 0.004,
            gameId: "steam:1145360",
            download: {
              shop: "steam",
              objectId: "1145360",
              uri: "magnet:?xt=urn:btih:gnf-hades",
              folderName: "Hades",
              downloadPath: "/games/Hades",
              progress: 0.63 + index * 0.004,
              downloader: 1,
              bytesDownloaded: 8_214_937_600,
              fileSize: 13_035_681_024,
              shouldSeed: true,
              status: "active",
              queued: false,
              timestamp: Date.now() - 8 * 60 * 1000,
              extracting: false,
              automaticallyExtract: false,
              automaticallyDeleteArchiveFiles: false,
            },
          })
        );
      },
      700 + index * 140
    );
  });
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Provider store={store}>
      <HashRouter>
        <CollectionContextMenuProvider>
          <GameOptionsModalProvider>
            <Routes>
              <Route element={<App />}>
                <Route path="/" element={<Home />} />
                <Route path="/catalogue" element={<Catalogue />} />
                <Route path="/library" element={<Library />} />
                <Route path="/downloads" element={<Downloads />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/achievements" element={<Achievements />} />
              </Route>
              <Route path="/qa/save-sync" element={<SaveSyncFixture />} />
            </Routes>
          </GameOptionsModalProvider>
        </CollectionContextMenuProvider>
      </HashRouter>
    </Provider>
  </React.StrictMode>
);
