import { useState, useEffect, useCallback, useRef } from "react";
import { matchLocalLibrary } from "./local-library-search";
import { useAppSelector } from "./redux";
import { debounce } from "lodash-es";
import { logger } from "@renderer/logger";
import type { GameShop } from "@types";

export type SuggestionShop = "steam" | "launchbox";

export interface SearchSuggestion {
  title: string;
  objectId: string;
  shop: GameShop;
  iconUrl: string | null;
  source: "library" | "catalogue";
}

export function useSearchSuggestions(
  query: string,
  isOnLibraryPage: boolean,
  enabled: boolean = true,
  shop: SuggestionShop = "steam"
) {
  const [suggestions, setSuggestions] = useState<SearchSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const library = useAppSelector((state) => state.library.value);
  const abortControllerRef = useRef<AbortController | null>(null);
  const cacheRef = useRef<Map<string, SearchSuggestion[]>>(new Map());
  const getLibrarySuggestions = useCallback(
    (searchQuery: string, limit = 3): SearchSuggestion[] =>
      matchLocalLibrary(library, searchQuery, limit, true).map((game) => ({
        title: game.title,
        objectId: game.objectId,
        shop: game.shop,
        iconUrl: game.customIconUrl ?? game.iconUrl,
        source: "library",
      })),
    [library]
  );

  const fetchCatalogueSuggestions = useCallback(
    async (
      searchQuery: string,
      limit: number = 3,
      shopParam: SuggestionShop = "steam",
      localMatches: SearchSuggestion[] = []
    ) => {
      if (!searchQuery.trim() || searchQuery.length < 2) {
        setSuggestions([]);
        setIsLoading(false);
        return;
      }

      const cacheKey = `${searchQuery.toLowerCase()}_${limit}_${shopParam}`;
      const cachedResults = cacheRef.current.get(cacheKey);

      const merged = (remote: SearchSuggestion[]) => {
        const keys = new Set(
          localMatches.map((item) => `${item.shop}:${item.objectId}`)
        );
        return [
          ...localMatches,
          ...remote.filter(
            (item) => !keys.has(`${item.shop}:${item.objectId}`)
          ),
        ];
      };
      if (cachedResults) {
        setSuggestions(merged(cachedResults));
        setIsLoading(false);
        return;
      }

      abortControllerRef.current?.abort();
      const abortController = new AbortController();
      abortControllerRef.current = abortController;

      setIsLoading(true);

      try {
        const response = await window.electron.hydraApi.get<
          {
            title: string;
            objectId: string;
            shop: GameShop;
            iconUrl: string | null;
          }[]
        >("/catalogue/search/suggestions", {
          params: {
            query: searchQuery,
            limit,
            shop: shopParam,
          },
          needsAuth: false,
        });

        if (abortController.signal.aborted) return;

        const catalogueSuggestions: SearchSuggestion[] = response.map(
          (item) => ({
            ...item,
            source: "catalogue" as const,
          })
        );

        cacheRef.current.set(cacheKey, catalogueSuggestions);
        setSuggestions(merged(catalogueSuggestions));
      } catch (error) {
        if (!abortController.signal.aborted) {
          setSuggestions(localMatches);
          logger.error("Failed to fetch catalogue suggestions", error);
        }
      } finally {
        if (!abortController.signal.aborted) {
          setIsLoading(false);
        }
      }
    },
    []
  );

  const debouncedFetchCatalogue = useRef(
    debounce(fetchCatalogueSuggestions, 300)
  ).current;

  useEffect(() => {
    if (!enabled || !query || query.length < 2) {
      setSuggestions([]);
      setIsLoading(false);
      abortControllerRef.current?.abort();
      debouncedFetchCatalogue.cancel();
      return;
    }

    if (isOnLibraryPage) {
      const librarySuggestions = getLibrarySuggestions(query, 3);
      setSuggestions(librarySuggestions);
      setIsLoading(false);
    } else {
      const localMatches = getLibrarySuggestions(query, 3);
      setSuggestions(localMatches);
      debouncedFetchCatalogue(query, 3, shop, localMatches);
    }

    return () => {
      debouncedFetchCatalogue.cancel();
      abortControllerRef.current?.abort();
    };
  }, [
    query,
    isOnLibraryPage,
    enabled,
    shop,
    getLibrarySuggestions,
    debouncedFetchCatalogue,
  ]);

  return { suggestions, isLoading };
}
