import React, { lazy } from "react";
import ReactDOM from "react-dom/client";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { Provider } from "react-redux";
import LanguageDetector from "i18next-browser-languagedetector";
import { HashRouter, Route, Routes } from "react-router-dom";

import "@fontsource/noto-sans/400.css";
import "@fontsource/noto-sans/500.css";
import "@fontsource/noto-sans/700.css";
import "@fontsource/space-grotesk/700.css";

import "react-loading-skeleton/dist/skeleton.css";
import "react-tooltip/dist/react-tooltip.css";

import { CollectionContextMenuProvider } from "@renderer/context";
import { GameOptionsModalProvider } from "@renderer/context/game-options-modal/game-options-modal.context";
import { SuspenseWrapper } from "@renderer/components";

import { App } from "./app";

import { store } from "./store";

import resources from "@locales";

import { logger } from "./logger";
import { addCookieInterceptor } from "./cookies";
import { clearStateFromPreviousSession } from "./session-state";
import * as Sentry from "@sentry/react";
import { ErrorBoundary } from "./components/error-boundary/error-boundary";
import { levelDBService } from "./services/leveldb.service";
// Only the start screen (Home) and the shared shell are in the entry bundle.
// Every other screen — including the whole Big Picture tree — is fetched the
// first time its route opens, so an idle window does not hold code it will
// never run.
import Home from "./pages/home/home";
import { AchievementNotificationOverlay } from "./components/achievements/notification/achievement-notification-overlay";

const Catalogue = lazy(() => import("./pages/catalogue/catalogue"));
const Downloads = lazy(() => import("./pages/downloads/downloads"));
const GameDetails = lazy(() => import("./pages/game-details/game-details"));
const RecompilationPage = lazy(
  () => import("./pages/recompilation/recompilation-page")
);
const Settings = lazy(() => import("./pages/settings/settings"));
const Profile = lazy(() => import("./pages/profile/profile"));
const Achievements = lazy(() => import("./pages/achievements/achievements"));
const ThemeEditor = lazy(() => import("./pages/theme-editor/theme-editor"));
const Library = lazy(() => import("./pages/library/library"));
const Notifications = lazy(() => import("./pages/notifications/notifications"));
const Shop = lazy(() => import("./pages/shop/shop"));
const Leaderboards = lazy(() => import("./pages/leaderboards/leaderboards"));
const AchievementNotification = lazy(() =>
  import("./pages/achievements/notification/achievement-notification").then(
    (module) => ({ default: module.AchievementNotification })
  )
);
const GameLauncher = lazy(() => import("./pages/game-launcher/game-launcher"));
const FriendsWindow = lazy(
  () => import("./pages/friends-window/friends-window")
);
const ChatWindow = lazy(() => import("./pages/chat-window/chat-window"));
const AuthWindow = lazy(() => import("./pages/auth-window/auth-window"));
const RetroAchievementsConnectionWindow = lazy(
  () =>
    import(
      "./pages/retroachievements-connection-window/retroachievements-connection-window"
    )
);
const BigPictureApp = lazy(() => import("../../big-picture/src/app"));
const BigPictureCatalogue = lazy(
  () => import("../../big-picture/src/pages/catalogue/catalogue")
);
const BigPictureComponentLab = lazy(
  () => import("../../big-picture/src/pages/component-lab/component-lab")
);
const BigPictureDownloads = lazy(
  () => import("../../big-picture/src/pages/downloads/downloads")
);
const BigPictureHome = lazy(
  () => import("../../big-picture/src/pages/home/home")
);
const BigPictureSettings = lazy(
  () => import("../../big-picture/src/pages/settings/settings")
);
const BigPictureLibrary = lazy(
  () => import("../../big-picture/src/pages/library/page")
);
const BigPictureGame = lazy(
  () => import("../../big-picture/src/pages/game/game")
);
const BigPictureGameAchievements = lazy(
  () =>
    import("../../big-picture/src/pages/game-achievements/game-achievements")
);
const BigPictureProfile = lazy(
  () => import("../../big-picture/src/pages/profile/profile")
);

console.log = logger.log;

Sentry.init({
  dsn: import.meta.env.RENDERER_VITE_SENTRY_DSN,
  integrations: [
    Sentry.browserTracingIntegration(),
    Sentry.replayIntegration(),
  ],
  tracesSampleRate: 0.5,
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 0,
  release: "hydra-launcher@" + (await globalThis.electron.getVersion()),
});

globalThis.addEventListener("unhandledrejection", (event) => {
  logger.error("Unhandled promise rejection", event.reason);
});

globalThis.addEventListener("error", (event) => {
  logger.error("Uncaught error", event.error ?? event.message);
});

const isStaging = await globalThis.electron.isStaging();
addCookieInterceptor(isStaging);

await clearStateFromPreviousSession();

const syncDocumentLanguage = (language: string) => {
  document.documentElement.lang = language;
  document.documentElement.dir = i18n.dir(language);
};

await i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    fallbackLng: "en",
    interpolation: {
      escapeValue: false,
    },
  });

const userPreferences = (await levelDBService.get(
  "userPreferences",
  null,
  "json"
)) as { language?: string } | null;

if (userPreferences?.language) {
  await i18n.changeLanguage(userPreferences.language);
} else {
  globalThis.electron.updateUserPreferences({ language: i18n.language });
}

syncDocumentLanguage(i18n.language);
i18n.on("languageChanged", syncDocumentLanguage);

// Every BrowserWindow runs its own renderer with its own i18n instance, so a
// language change must be applied per-window. Subscribe here (the shared entry
// for all routes) so detached windows — friends, game-launcher, etc. — react
// too, not just the routes mounted under <App />.
globalThis.electron.onUserPreferencesUpdated((preferences) => {
  if (preferences?.language && preferences.language !== i18n.language) {
    i18n.changeLanguage(preferences.language).catch((error) => {
      console.error("Failed to change language", error);
    });
  }
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <Provider store={store}>
      <ErrorBoundary>
        <HashRouter>
          <CollectionContextMenuProvider>
            <GameOptionsModalProvider>
              <AchievementNotificationOverlay />
              <Routes>
                <Route element={<App />}>
                  <Route path="/" element={<Home />} />
                  <Route
                    path="/catalogue"
                    element={<SuspenseWrapper Component={Catalogue} />}
                  />
                  <Route
                    path="/library"
                    element={<SuspenseWrapper Component={Library} />}
                  />
                  <Route
                    path="/downloads"
                    element={<SuspenseWrapper Component={Downloads} />}
                  />
                  <Route
                    path="/game/:shop/:objectId"
                    element={<SuspenseWrapper Component={GameDetails} />}
                  />
                  <Route
                    path="/recompilation/:objectId/:slug"
                    element={<SuspenseWrapper Component={RecompilationPage} />}
                  />
                  <Route
                    path="/settings"
                    element={<SuspenseWrapper Component={Settings} />}
                  />
                  <Route
                    path="/profile/:userId"
                    element={<SuspenseWrapper Component={Profile} />}
                  />
                  <Route
                    path="/achievements"
                    element={<SuspenseWrapper Component={Achievements} />}
                  />
                  <Route
                    path="/notifications"
                    element={<SuspenseWrapper Component={Notifications} />}
                  />
                  <Route
                    path="/shop"
                    element={<SuspenseWrapper Component={Shop} />}
                  />
                  <Route
                    path="/leaderboards"
                    element={<SuspenseWrapper Component={Leaderboards} />}
                  />
                </Route>

                <Route
                  path="/theme-editor"
                  element={<SuspenseWrapper Component={ThemeEditor} />}
                />
                <Route
                  path="/achievement-notification"
                  element={
                    <SuspenseWrapper Component={AchievementNotification} />
                  }
                />
                <Route
                  path="/game-launcher"
                  element={<SuspenseWrapper Component={GameLauncher} />}
                />
                <Route
                  path="/friends-window"
                  element={<SuspenseWrapper Component={FriendsWindow} />}
                />
                <Route
                  path="/chat-window"
                  element={<SuspenseWrapper Component={ChatWindow} />}
                />
                <Route
                  path="/auth-window"
                  element={<SuspenseWrapper Component={AuthWindow} />}
                />
                <Route
                  path="/retroachievements-connection"
                  element={
                    <SuspenseWrapper
                      Component={RetroAchievementsConnectionWindow}
                    />
                  }
                />

                <Route
                  path="/big-picture"
                  element={<SuspenseWrapper Component={BigPictureApp} />}
                >
                  <Route
                    index
                    element={<SuspenseWrapper Component={BigPictureHome} />}
                  />
                  <Route
                    path="catalogue"
                    element={
                      <SuspenseWrapper Component={BigPictureCatalogue} />
                    }
                  />
                  <Route
                    path="component-lab"
                    element={
                      <SuspenseWrapper Component={BigPictureComponentLab} />
                    }
                  />
                  <Route
                    path="downloads"
                    element={
                      <SuspenseWrapper Component={BigPictureDownloads} />
                    }
                  />
                  <Route
                    path="settings"
                    element={<SuspenseWrapper Component={BigPictureSettings} />}
                  />
                  <Route
                    path="library"
                    element={<SuspenseWrapper Component={BigPictureLibrary} />}
                  />
                  <Route
                    path="profile/:userId?"
                    element={<SuspenseWrapper Component={BigPictureProfile} />}
                  />
                  <Route
                    path="game/:shop/:objectId"
                    element={<SuspenseWrapper Component={BigPictureGame} />}
                  />
                  <Route
                    path="game/:shop/:objectId/achievements"
                    element={
                      <SuspenseWrapper Component={BigPictureGameAchievements} />
                    }
                  />
                </Route>
              </Routes>
            </GameOptionsModalProvider>
          </CollectionContextMenuProvider>
        </HashRouter>
      </ErrorBoundary>
    </Provider>
  </React.StrictMode>
);
