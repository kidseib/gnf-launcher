import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { levelDBService } from "@renderer/services/leveldb.service";
import { logger } from "@renderer/logger";
import { orderBy } from "lodash-es";
import { useNavigate } from "react-router-dom";

import Skeleton, { SkeletonTheme } from "react-loading-skeleton";

import { Button, GameCard, Hero } from "@renderer/components";
import { useLibrary } from "@renderer/hooks";
import type {
  DownloadSource,
  LibraryGame,
  ShopAssets,
  Steam250Game,
} from "@types";

import flameIconStatic from "@renderer/assets/icons/flame-static.png";
import flameIconAnimated from "@renderer/assets/icons/flame-animated.gif";
import starsIconAnimated from "@renderer/assets/icons/stars-animated.gif";

import {
  buildGameDetailsPath,
  ensureArray,
  isGameInstalled,
} from "@renderer/helpers";
import { CatalogueCategory } from "@shared";
import "./home.scss";

export default function Home() {
  const { t } = useTranslation("home");
  const navigate = useNavigate();
  const { library } = useLibrary();

  const [animateFlame, setAnimateFlame] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [randomGame, setRandomGame] = useState<Steam250Game | null>(null);

  // The storefront's recent row is the user's own play history, not a
  // recommendation we cannot back with data.
  const recentGames = useMemo(
    () =>
      library
        .filter(
          (game) =>
            game.lastTimePlayed &&
            ((game as LibraryGame & { customLibraryHeroImageUrl?: string })
              .customLibraryHeroImageUrl ||
              game.libraryHeroImageUrl ||
              game.coverImageUrl)
        )
        .sort(
          (left, right) =>
            new Date(right.lastTimePlayed ?? 0).getTime() -
            new Date(left.lastTimePlayed ?? 0).getTime()
        )
        .slice(0, 6),
    [library]
  );

  const [currentCatalogueCategory, setCurrentCatalogueCategory] = useState(
    CatalogueCategory.Hot
  );

  const [catalogue, setCatalogue] = useState<
    Record<CatalogueCategory, ShopAssets[]>
  >({
    [CatalogueCategory.Hot]: [],
    [CatalogueCategory.Weekly]: [],
    [CatalogueCategory.Achievements]: [],
  });

  const getCatalogue = useCallback(async (category: CatalogueCategory) => {
    setLoadError(null);
    try {
      setCurrentCatalogueCategory(category);
      setIsLoading(true);

      // Local metadata must never blank discovery. If the profile database is
      // unavailable, Home still shows the service catalogue without source
      // filters instead of replacing the page with an error.
      let downloadSources: DownloadSource[] = [];
      try {
        const sources = (await levelDBService.values(
          "downloadSources"
        )) as DownloadSource[];
        downloadSources = orderBy(sources, "createdAt", "desc");
      } catch (error) {
        logger.error("Failed to load download sources for Home", error);
      }

      const params = {
        take: 12,
        skip: 0,
        downloadSourceIds: downloadSources.map((source) => source.id),
      };

      const catalogue = await window.electron.hydraApi.get<ShopAssets[]>(
        `/catalogue/${category}`,
        {
          params,
          needsAuth: false,
        }
      );

      setCatalogue((prev) => ({
        ...prev,
        [category]: ensureArray<ShopAssets>(
          catalogue,
          `/catalogue/${category}`
        ),
      }));
    } catch (error) {
      logger.error(`Failed to load the ${category} catalogue`, error);
      setCatalogue((prev) => ({ ...prev, [category]: [] }));
      setLoadError(
        error instanceof Error && error.message
          ? error.message
          : "The catalogue service is unavailable."
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  const getRandomGame = useCallback(() => {
    window.electron.getRandomGame().then((game) => {
      if (game) setRandomGame(game);
    });
  }, []);

  const handleRandomizerClick = () => {
    if (randomGame) {
      navigate(
        buildGameDetailsPath(
          { ...randomGame, shop: "steam" },
          {
            fromRandomizer: "1",
          }
        )
      );
    }
  };

  const handleCategoryClick = (category: CatalogueCategory) => {
    if (category !== currentCatalogueCategory) {
      getCatalogue(category);
    }
  };

  useEffect(() => {
    setIsLoading(true);
    getCatalogue(CatalogueCategory.Hot);

    getRandomGame();
  }, [getCatalogue, getRandomGame, retryNonce]);

  const categories = Object.values(CatalogueCategory);

  const handleMouseEnterCategory = (category: CatalogueCategory) => {
    if (category === CatalogueCategory.Hot) {
      setAnimateFlame(true);
    }
  };

  const handleMouseLeaveCategory = (category: CatalogueCategory) => {
    if (category === CatalogueCategory.Hot) {
      setAnimateFlame(false);
    }
  };

  return (
    <SkeletonTheme baseColor="#12152f" highlightColor="#242752">
      <section className="home__content">
        <Hero />

        {recentGames.length > 0 && (
          <section className="home__recent" aria-labelledby="home-recent-title">
            <header className="home__recent-header">
              <div>
                <span className="home__eyebrow">Continue</span>
                <h2 id="home-recent-title">Jump back in</h2>
              </div>
              <Button
                theme="outline"
                size="small"
                onClick={() => navigate("/library")}
              >
                Open library
              </Button>
            </header>

            <ul className="home__recent-list">
              {recentGames.map((game) => (
                <li key={game.id}>
                  <button
                    type="button"
                    className="home__recent-card"
                    onClick={() =>
                      navigate(
                        buildGameDetailsPath({
                          ...game,
                          shop: game.shop,
                          objectId: game.objectId,
                        })
                      )
                    }
                  >
                    <span className="home__recent-cover">
                      <img
                        src={
                          (
                            game as LibraryGame & {
                              customLibraryHeroImageUrl?: string;
                            }
                          ).customLibraryHeroImageUrl ??
                          game.libraryHeroImageUrl ??
                          game.coverImageUrl ??
                          game.libraryImageUrl ??
                          undefined
                        }
                        alt=""
                        loading="lazy"
                      />
                      {isGameInstalled(game) && (
                        <span className="home__recent-installed">
                          Installed
                        </span>
                      )}
                    </span>
                    <span className="home__recent-title">{game.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="home__header">
          <ul className="home__buttons-list">
            {categories.map((category) => (
              <li key={category}>
                <Button
                  theme={
                    category === currentCatalogueCategory
                      ? "primary"
                      : "outline"
                  }
                  aria-pressed={category === currentCatalogueCategory}
                  onClick={() => handleCategoryClick(category)}
                  onMouseEnter={() => handleMouseEnterCategory(category)}
                  onMouseLeave={() => handleMouseLeaveCategory(category)}
                >
                  {category === CatalogueCategory.Hot && (
                    <div className="home__icon-wrapper">
                      <img
                        src={flameIconStatic}
                        alt=""
                        className="home__flame-icon"
                        style={{ display: animateFlame ? "none" : "block" }}
                      />
                      <img
                        src={flameIconAnimated}
                        alt=""
                        className="home__flame-icon"
                        style={{ display: animateFlame ? "block" : "none" }}
                      />
                    </div>
                  )}

                  {t(category)}
                </Button>
              </li>
            ))}
          </ul>

          <div className="home__header-actions">
            <Button theme="outline" onClick={() => navigate("/library")}>
              {t("library", { ns: "sidebar" })}
            </Button>
            <Button
              onClick={handleRandomizerClick}
              theme="outline"
              disabled={!randomGame}
            >
              <div className="home__icon-wrapper">
                <img
                  src={starsIconAnimated}
                  alt=""
                  className="home__stars-icon"
                />
              </div>
              {t("surprise_me")}
            </Button>
          </div>
        </section>

        <h2 className="home__title">
          {currentCatalogueCategory === CatalogueCategory.Hot && (
            <div className="home__title-icon">
              <img
                src={flameIconAnimated}
                alt=""
                className="home__title-flame-icon"
              />
            </div>
          )}

          {t(currentCatalogueCategory)}
        </h2>

        <section className="home__cards">
          {loadError ? (
            <div className="home__error" role="alert">
              <div>
                <h3>{t("catalogue_unavailable")}</h3>
                <p>{loadError}</p>
              </div>
              <Button
                theme="outline"
                onClick={() => setRetryNonce((value) => value + 1)}
              >
                {t("retry")}
              </Button>
            </div>
          ) : isLoading ? (
            Array.from({ length: 12 }).map((_, index) => (
              <Skeleton key={index} className="home__card-skeleton" />
            ))
          ) : catalogue[currentCatalogueCategory].length === 0 ? (
            <p className="home__empty">{t("no_results")}</p>
          ) : (
            catalogue[currentCatalogueCategory].map((result) => (
              <GameCard
                key={result.objectId}
                game={result}
                onClick={() => navigate(buildGameDetailsPath(result))}
              />
            ))
          )}
        </section>
      </section>
    </SkeletonTheme>
  );
}
