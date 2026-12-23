import {
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { PencilIcon } from "@primer/octicons-react";
import { ImageDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";

import { HeroPanel } from "./hero";
import { DescriptionHeader } from "./description-header/description-header";
import { GallerySlider } from "./gallery-slider/gallery-slider";
import { Sidebar } from "./sidebar/sidebar";
import { GameReviews } from "./game-reviews";
import { ReviewPromptBanner } from "./review-prompt-banner";
import { useReviewPrompt } from "./use-review-prompt";
import { useUserReviewStatus } from "./use-user-review-status";
import { GameLogo } from "./game-logo";
import { CloudSaveWidget } from "./cloud-save-v2";
import { getCloudSaveVisibility } from "./cloud-save-visibility";
import { SimilarGames } from "./similar-games/similar-games";

import {
  AuthPage,
  getDisplayedPlayTimeInMilliseconds,
  isCenteredDescriptionElement,
  normalizeDescriptionHtml,
} from "@shared";
import { recompCatalogueKeyForObjectId } from "../../../../shared/plugins/recomplauncher.js";
import { cloudSyncContext, gameDetailsContext } from "@renderer/context";

import cloudIconAnimated from "@renderer/assets/icons/cloud-animated.gif";
import tvEffectVideo from "@renderer/assets/emulation/tv-effect.mp4";
import {
  useUserDetails,
  useLibrary,
  useAppSelector,
  useToast,
} from "@renderer/hooks";
import { Button } from "@renderer/components";
import {
  CLASSICS_PS_PLATFORM_LABELS,
  resolveClassicsBadge,
} from "@renderer/helpers";
import {
  EMULATOR_ICONS,
  RETROARCH_EMULATOR_ICON,
} from "@renderer/pages/settings/emulation/emulator-icons";
import "./game-details.scss";
import "./hero.scss";
import {
  PROVIDER_DISABLED_MESSAGE,
  isProviderDisabled,
} from "@renderer/helpers/plugin-errors";

const preserveCenteredMedia = (
  element: HTMLElement,
  originalCentered: boolean
) => {
  if (!originalCentered) return;
  // The description stylesheet makes media block-level, which ignores
  // text-align: center; auto margins keep centered screenshots centered.
  element.style.marginLeft = "auto";
  element.style.marginRight = "auto";
};

const processMediaElements = (document: Document) => {
  const $images = Array.from(document.querySelectorAll("img"));
  $images.forEach(($image) => {
    const wasCentered = isCenteredDescriptionElement($image);
    $image.loading = "lazy";
    $image.removeAttribute("width");
    $image.removeAttribute("height");
    $image.removeAttribute("style");
    $image.style.maxWidth = "100%";
    $image.style.width = "auto";
    $image.style.height = "auto";
    $image.style.boxSizing = "border-box";
    preserveCenteredMedia($image, wasCentered);
  });

  // Handle videos the same way
  const $videos = Array.from(document.querySelectorAll("video"));
  $videos.forEach(($video) => {
    const wasCentered = isCenteredDescriptionElement($video);
    $video.removeAttribute("width");
    $video.removeAttribute("height");
    $video.removeAttribute("style");
    $video.style.maxWidth = "100%";
    $video.style.width = "auto";
    $video.style.height = "auto";
    $video.style.boxSizing = "border-box";
    preserveCenteredMedia($video, wasCentered);
  });
};

const getImageWithCustomPriority = (
  customUrl: string | null | undefined,
  originalUrl: string | null | undefined,
  fallbackUrl?: string | null | undefined
) => {
  return customUrl || originalUrl || fallbackUrl || "";
};

export function GameDetailsContent() {
  const { t } = useTranslation("game_details");
  const [searchParams] = useSearchParams();
  const reviewsRef = useRef<HTMLDivElement>(null);

  const {
    objectId,
    shopDetails,
    game,
    presentation,
    catalogueGame,
    hasNSFWContentBlocked,
    shop,
    setShowGameOptionsModal,
    setGameOptionsInitialCategory,
    refreshGameDetails,
  } = useContext(gameDetailsContext);

  const { userDetails } = useUserDetails();
  const { library } = useLibrary();

  const { getGameArtifacts } = useContext(cloudSyncContext);
  const cloudSaveVisibility = game
    ? getCloudSaveVisibility(game.shop, game.platform)
    : null;

  // Shops GNF has no details backend for (custom imports, RecompLauncher)
  // carry their catalogue blurb on the library record, written by the import
  // or by "Update art & metadata". Showing that beats an empty page, and it
  // costs nothing on a page view.
  const catalogueAbout = useMemo(() => {
    if (shopDetails?.about_the_game) return null;
    return game?.description?.trim() ? game.description : null;
  }, [shopDetails, game]);

  // Release date and publisher exist only when the source gave them; the
  // line is omitted, not filled with placeholders, when it did not.
  const catalogueMeta = useMemo(() => {
    const parts: string[] = [];
    if (game?.releaseDate) parts.push(game.releaseDate);
    if (game?.publishers?.length) parts.push(game.publishers.join(", "));
    return parts.join(" · ");
  }, [game?.releaseDate, game?.publishers]);

  const aboutTheGame = useMemo(() => {
    if (catalogueAbout) {
      const document = new DOMParser().parseFromString(
        normalizeDescriptionHtml(catalogueAbout),
        "text/html"
      );
      processMediaElements(document);
      return document.body.outerHTML;
    }

    const aboutTheGame = shopDetails?.about_the_game;
    if (aboutTheGame) {
      const document = new DOMParser().parseFromString(
        normalizeDescriptionHtml(aboutTheGame),
        "text/html"
      );

      processMediaElements(document);

      return document.body.outerHTML;
    }

    if (game?.shop === "custom") {
      return "";
    }

    return t("no_shop_details");
  }, [shopDetails, t, game?.shop, catalogueAbout]);

  const isRecompLauncherGame =
    game?.shop === "custom" &&
    Boolean(recompCatalogueKeyForObjectId(game.objectId));
  const [recompArtBusy, setRecompArtBusy] = useState(false);

  /** Pulls this game's art and metadata from the catalogue, then reloads. */
  const updateRecompArt = async () => {
    setRecompArtBusy(true);
    try {
      const { scanned, updated, failed } =
        await window.electron.refreshRecompLauncherMetadata();
      await refreshGameDetails();
      if (failed > 0) {
        showErrorToast(
          `Updated ${updated} ${updated === 1 ? "game" : "games"}, but ${failed} could not be saved. Try again.`
        );
      } else if (updated === 0) {
        showSuccessToast(
          scanned === 0
            ? "No RecompLauncher games to update."
            : "Art and metadata are already up to date."
        );
      } else {
        showSuccessToast(
          `Updated art and metadata for ${updated} ${updated === 1 ? "game" : "games"}.`
        );
      }
    } catch (error) {
      showErrorToast(
        error instanceof Error
          ? error.message.replace(
              /^Error invoking remote method '[^']+': Error: /,
              ""
            )
          : "Could not reach the RecompLauncher catalogue."
      );
    } finally {
      setRecompArtBusy(false);
    }
  };

  const [backdropOpacity, setBackdropOpacity] = useState(1);
  const [isDescriptionExpanded, setIsDescriptionExpanded] = useState(false);
  const [isDescriptionOverflowing, setIsDescriptionOverflowing] =
    useState(false);
  const descriptionRef = useRef<HTMLDivElement>(null);

  // Check if the current game is in the user's library
  const isGameInLibrary = useMemo(() => {
    if (!library || !shop || !objectId) return false;
    return library.some(
      (libItem) => libItem.shop === shop && libItem.objectId === objectId
    );
  }, [library, shop, objectId]);

  const { hasUserReviewed, isCheckingUserReview, updateHasUserReviewed } =
    useUserReviewStatus({
      shop,
      objectId,
      userDetailsId: userDetails?.id,
    });

  const { showPrompt, isPromptPending, dismissPrompt } = useReviewPrompt({
    shop,
    objectId,
    playTimeInMilliseconds: getDisplayedPlayTimeInMilliseconds({
      playTimeInMilliseconds: game?.playTimeInMilliseconds ?? 0,
      steamPlayTimeInMilliseconds: game?.steamPlayTimeInMilliseconds,
      epicPlayTimeInMilliseconds: game?.epicPlayTimeInMilliseconds,
    }),
    userDetailsId: userDetails?.id,
    isGameInLibrary,
    hasUserReviewed,
    isCheckingUserReview,
  });

  const handleReviewPromptYes = () => {
    dismissPrompt({ persist: false });
    reviewsRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const handleReviewPromptLater = () => {
    dismissPrompt({ persist: true });
  };

  useEffect(() => {
    setBackdropOpacity(1);
  }, [objectId]);

  useLayoutEffect(() => {
    const el = descriptionRef.current;
    if (!el) {
      setIsDescriptionOverflowing(false);
      return;
    }

    const images = Array.from(el.querySelectorAll("img"));
    const videos = Array.from(el.querySelectorAll("video"));
    const isMediaPending = () =>
      images.some((img) => !img.complete) ||
      videos.some((video) => video.readyState === 0);

    const measure = () => {
      const collapsedMaxHeight = 300;
      // While media is still loading the text alone may fit, but the
      // finished description almost never does. Assume it overflows until
      // the media has loaded, so "Show more" doesn't pop in and push the
      // page down later.
      setIsDescriptionOverflowing(
        el.scrollHeight > collapsedMaxHeight || isMediaPending()
      );
    };

    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(el);

    const onMediaLoad = () => measure();
    images.forEach((img) => {
      if (!img.complete) {
        img.addEventListener("load", onMediaLoad);
        img.addEventListener("error", onMediaLoad);
      }
    });
    videos.forEach((video) => {
      if (video.readyState === 0) {
        video.addEventListener("loadedmetadata", onMediaLoad);
        video.addEventListener("error", onMediaLoad);
      }
    });

    return () => {
      observer.disconnect();
      images.forEach((img) => {
        img.removeEventListener("load", onMediaLoad);
        img.removeEventListener("error", onMediaLoad);
      });
      videos.forEach((video) => {
        video.removeEventListener("loadedmetadata", onMediaLoad);
        video.removeEventListener("error", onMediaLoad);
      });
    };
  }, [aboutTheGame]);

  const handleLegacyCloudSaveButtonClick = () => {
    if (!userDetails) {
      globalThis.window.electron.openAuthWindow(AuthPage.SignIn);
      return;
    }

    setGameOptionsInitialCategory("hydra_cloud_legacy");
    setShowGameOptionsModal(true);
  };

  const handleEditGameClick = () => {
    setGameOptionsInitialCategory("assets");
    setShowGameOptionsModal(true);
  };

  useEffect(() => {
    getGameArtifacts();
  }, [getGameArtifacts]);

  // Scroll to reviews section if reviews=true in URL
  useEffect(() => {
    const shouldScrollToReviews = searchParams.get("reviews") === "true";
    if (shouldScrollToReviews && reviewsRef.current) {
      setTimeout(() => {
        reviewsRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 500);
    }
  }, [searchParams, objectId]);

  const userPreferences = useAppSelector(
    (state) => state.userPreferences.value
  );
  const hideClassicsBookmark = userPreferences?.hideClassicsBookmark ?? false;
  const classicsUseHeroLayout = userPreferences?.classicsUseHeroLayout ?? false;

  const { showErrorToast, showSuccessToast } = useToast();
  const isCustomGame = game?.shop === "custom";
  const isLaunchboxGame = shop === "launchbox";
  const renderClassicsHero = isLaunchboxGame && !classicsUseHeroLayout;

  const heroImage = isCustomGame
    ? game?.libraryHeroImageUrl || game?.iconUrl || ""
    : getImageWithCustomPriority(
        (presentation ?? game)?.customHeroImageUrl,
        shopDetails?.assets?.libraryHeroImageUrl
      );

  const launchboxCover = isLaunchboxGame
    ? game?.customCoverImageUrl ||
      shopDetails?.assets?.coverImageUrl ||
      shopDetails?.assets?.libraryImageUrl ||
      game?.libraryImageUrl ||
      shopDetails?.assets?.iconUrl ||
      game?.iconUrl ||
      ""
    : "";

  const resolvedHeroImage = isLaunchboxGame
    ? heroImage || launchboxCover
    : heroImage;

  const launchboxPlatform = isLaunchboxGame
    ? (game?.platform ?? shopDetails?.platform ?? null)
    : null;

  const launchboxTitle = isLaunchboxGame
    ? (game?.title ?? shopDetails?.name ?? "")
    : "";

  const classicsBadge = resolveClassicsBadge(
    "launchbox",
    isLaunchboxGame ? launchboxPlatform : null,
    CLASSICS_PS_PLATFORM_LABELS,
    {
      emulatorIcons: EMULATOR_ICONS,
      retroarchIcon: RETROARCH_EMULATOR_ICON,
    }
  );

  const classicsChipLabel = classicsBadge.label ?? launchboxPlatform;

  const classicsChips =
    isLaunchboxGame && classicsChipLabel ? (
      <div className="game-details__hero-classics-chips">
        <span className="game-details__hero-classics-chip">
          {classicsChipLabel}
        </span>
        {classicsBadge.icon && (
          <span className="game-details__hero-classics-chip game-details__hero-classics-chip--icon">
            <img src={classicsBadge.icon} alt="" />
          </span>
        )}
      </div>
    ) : null;

  const heroImageContent = resolvedHeroImage ? (
    <img
      src={resolvedHeroImage}
      className="game-details__hero-image"
      alt={game?.title}
    />
  ) : (
    <div className="game-details__hero-image game-details__hero-image--placeholder" />
  );

  return (
    <div
      className={`game-details__wrapper ${hasNSFWContentBlocked ? "game-details__wrapper--blurred" : ""}`}
    >
      <section className="game-details__container">
        <div
          className={`game-details__hero${renderClassicsHero ? " game-details__hero--classics-wrapper" : ""}`}
        >
          {renderClassicsHero ? (
            <>
              <div className="game-details__hero--classics">
                <div className="game-details__hero-classics-backdrop">
                  {launchboxCover && (
                    <img src={launchboxCover} alt="" aria-hidden="true" />
                  )}
                  <div className="game-details__hero-classics-backdrop-overlay" />
                </div>
              </div>
              <div className="game-details__hero-classics-content">
                <div className="game-details__hero-classics-cover">
                  {launchboxCover && (
                    <img src={launchboxCover} alt={game?.title} />
                  )}
                </div>
                <div className="game-details__hero-classics-meta">
                  <h1 className="game-details__hero-classics-title">
                    {launchboxTitle}
                  </h1>
                  {classicsChips}
                </div>
              </div>
            </>
          ) : (
            heroImageContent
          )}

          {isLaunchboxGame && !hideClassicsBookmark && (
            <div className="game-details__hero-bookmark" aria-hidden="true">
              <div className="game-details__hero-classics-rainbow">
                <span className="game-details__hero-classics-stripe game-details__hero-classics-stripe--shadow game-details__hero-classics-stripe--orange">
                  <span className="game-details__hero-classics-stripe-band game-details__hero-classics-stripe-band--shadow" />
                </span>
                <span className="game-details__hero-classics-stripe game-details__hero-classics-stripe--shadow game-details__hero-classics-stripe--red">
                  <span className="game-details__hero-classics-stripe-band game-details__hero-classics-stripe-band--shadow" />
                </span>
                <span className="game-details__hero-classics-stripe game-details__hero-classics-stripe--shadow game-details__hero-classics-stripe--yellow">
                  <span className="game-details__hero-classics-stripe-band game-details__hero-classics-stripe-band--shadow" />
                </span>
                <span className="game-details__hero-classics-stripe game-details__hero-classics-stripe--shadow game-details__hero-classics-stripe--green">
                  <span className="game-details__hero-classics-stripe-band game-details__hero-classics-stripe-band--shadow" />
                </span>
                <span className="game-details__hero-classics-stripe game-details__hero-classics-stripe--shadow game-details__hero-classics-stripe--blue">
                  <span className="game-details__hero-classics-stripe-band game-details__hero-classics-stripe-band--shadow" />
                </span>

                <span className="game-details__hero-classics-stripe game-details__hero-classics-stripe--red">
                  <span className="game-details__hero-classics-stripe-band game-details__hero-classics-stripe-band--rtl game-details__hero-classics-stripe-band--delay-1">
                    <video
                      src={tvEffectVideo}
                      autoPlay
                      muted
                      loop
                      playsInline
                    />
                  </span>
                </span>
                <span className="game-details__hero-classics-stripe game-details__hero-classics-stripe--orange">
                  <span className="game-details__hero-classics-stripe-band game-details__hero-classics-stripe-band--ltr game-details__hero-classics-stripe-band--delay-2">
                    <video
                      src={tvEffectVideo}
                      autoPlay
                      muted
                      loop
                      playsInline
                    />
                  </span>
                </span>
                <span className="game-details__hero-classics-stripe game-details__hero-classics-stripe--yellow">
                  <span className="game-details__hero-classics-stripe-band game-details__hero-classics-stripe-band--rtl game-details__hero-classics-stripe-band--delay-3">
                    <video
                      src={tvEffectVideo}
                      autoPlay
                      muted
                      loop
                      playsInline
                    />
                  </span>
                </span>
                <span className="game-details__hero-classics-stripe game-details__hero-classics-stripe--green">
                  <span className="game-details__hero-classics-stripe-band game-details__hero-classics-stripe-band--ltr game-details__hero-classics-stripe-band--delay-4">
                    <video
                      src={tvEffectVideo}
                      autoPlay
                      muted
                      loop
                      playsInline
                    />
                  </span>
                </span>
                <span className="game-details__hero-classics-stripe game-details__hero-classics-stripe--blue">
                  <span className="game-details__hero-classics-stripe-band game-details__hero-classics-stripe-band--rtl game-details__hero-classics-stripe-band--delay-5">
                    <video
                      src={tvEffectVideo}
                      autoPlay
                      muted
                      loop
                      playsInline
                    />
                  </span>
                </span>
              </div>
            </div>
          )}

          <div
            className="game-details__hero-logo-backdrop"
            style={{ opacity: backdropOpacity }}
          >
            <div className="game-details__hero-content">
              {!renderClassicsHero && (
                <div className="game-details__hero-standard-meta">
                  <GameLogo
                    game={presentation ?? game}
                    shopDetails={shopDetails}
                  />
                  {classicsChips}
                </div>
              )}

              <div className="game-details__hero-buttons game-details__hero-buttons--right">
                {isRecompLauncherGame && (
                  <button
                    type="button"
                    className="game-details__edit-custom-game-button"
                    onClick={() => void updateRecompArt()}
                    title={
                      recompArtBusy
                        ? "Updating art…"
                        : "Update art & metadata from the RecompLauncher catalogue"
                    }
                    disabled={recompArtBusy}
                  >
                    <ImageDown size={16} />
                  </button>
                )}

                {game && (
                  <button
                    type="button"
                    className="game-details__edit-custom-game-button"
                    onClick={handleEditGameClick}
                    title={t("edit_game_modal_button")}
                  >
                    <PencilIcon size={16} />
                  </button>
                )}

                {game && cloudSaveVisibility?.hero === "legacy" && (
                  <button
                    type="button"
                    className="game-details__cloud-sync-button"
                    onClick={handleLegacyCloudSaveButtonClick}
                  >
                    <div className="game-details__cloud-icon-container">
                      <img
                        src={cloudIconAnimated}
                        alt=""
                        className="game-details__cloud-icon"
                      />
                    </div>
                    {t("cloud_save")}
                  </button>
                )}

                {game && objectId && cloudSaveVisibility?.hero === "v2" && (
                  <CloudSaveWidget />
                )}
              </div>
            </div>

            <div className="game-details__hero-panel">
              {isCustomGame && game?.objectId.startsWith("itch-") && (
                <Button
                  onClick={() =>
                    void window.electron
                      .openItchGame(game.objectId)
                      .catch((openError: unknown) =>
                        showErrorToast(
                          isProviderDisabled(openError)
                            ? PROVIDER_DISABLED_MESSAGE
                            : "Install the itch.io desktop app to open this game."
                        )
                      )
                  }
                >
                  Open in itch.io
                </Button>
              )}
              <HeroPanel />
            </div>
          </div>
        </div>

        <div className="game-details__description-container">
          <div className="game-details__description-content">
            <DescriptionHeader />

            {catalogueMeta && (
              <p className="game-details__catalogue-meta">{catalogueMeta}</p>
            )}

            {(showPrompt || isPromptPending) && (
              <ReviewPromptBanner
                pending={!showPrompt}
                onYesClick={handleReviewPromptYes}
                onLaterClick={handleReviewPromptLater}
              />
            )}

            <GallerySlider />

            {shopDetails?.about_the_game && (
              <h2 className="game-details__description-title">
                {t("about_this_game")}
              </h2>
            )}

            <div
              ref={descriptionRef}
              dangerouslySetInnerHTML={{
                __html: aboutTheGame,
              }}
              // Clamped from the first paint: images inside the description
              // load late, and measuring first let it render at full height
              // before collapsing.
              className={`game-details__description ${
                isDescriptionExpanded
                  ? "game-details__description--expanded"
                  : isDescriptionOverflowing
                    ? "game-details__description--clamped game-details__description--collapsed"
                    : "game-details__description--clamped"
              }`}
            />

            {aboutTheGame && isDescriptionOverflowing && (
              <button
                type="button"
                className="game-details__description-toggle"
                onClick={() => setIsDescriptionExpanded(!isDescriptionExpanded)}
              >
                {isDescriptionExpanded ? t("show_less") : t("show_more")}
              </button>
            )}

            {game?.screenshots && game.screenshots.length > 0 && (
              <section className="game-details__catalogue-gallery">
                <h2 className="game-details__catalogue-gallery-title">
                  {t("screenshots", { defaultValue: "Screenshots" })}
                </h2>
                <div className="game-details__catalogue-gallery-grid">
                  {game.screenshots.map((screenshot) => (
                    <img
                      key={screenshot}
                      src={screenshot}
                      alt=""
                      loading="lazy"
                    />
                  ))}
                </div>
              </section>
            )}

            {shop && objectId && (
              <SimilarGames
                objectId={catalogueGame.objectId}
                shop={catalogueGame.shop}
              />
            )}

            {shop !== "custom" && shop && objectId && (
              <div ref={reviewsRef}>
                <GameReviews
                  shop={shop}
                  objectId={objectId}
                  game={game}
                  userDetailsId={userDetails?.id}
                  hasUserReviewed={hasUserReviewed}
                  isCheckingUserReview={isCheckingUserReview}
                  onUserReviewedChange={updateHasUserReviewed}
                />
              </div>
            )}
          </div>

          {shop !== "custom" && <Sidebar />}
        </div>
      </section>
    </div>
  );
}
