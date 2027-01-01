import type {
  NormalizedListing,
  ProviderInfo,
  SearchListingResponse,
  SearchQuery,
  SearchResponse,
  SearchSort,
  TrackedVehicle,
} from "@cartracker/domain";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type ApiClient, createApiClient, describeApiError, isAbortError } from "./api/client.ts";
import { ActiveFilters } from "./components/ActiveFilters.tsx";
import { DashboardView } from "./components/DashboardView.tsx";
import { ListingDetailPanel } from "./components/ListingDetailPanel.tsx";
import { NotificationsView } from "./components/NotificationsView.tsx";
import { PreferencesView } from "./components/PreferencesView.tsx";
import { ResultsToolbar, type ViewMode } from "./components/ResultsToolbar.tsx";
import { type SearchLoadState, ResultsView, listingKey } from "./components/ResultsView.tsx";
import { SavedSearchesView } from "./components/SavedSearchesView.tsx";
import { SearchForm } from "./components/SearchForm.tsx";
import { TrackedView } from "./components/TrackedView.tsx";
import {
  buildSearchQuery,
  clearDraftFilter,
  clearQueryFilter,
  createDefaultFormState,
  createDefaultQuery,
  getActiveFilterChips,
  type FilterChipKey,
  type SearchFormState,
} from "./search/filters.ts";

const defaultApiClient = createApiClient();

export interface AppProps {
  apiClient?: ApiClient;
}

type AppView =
  "search" | "tracked" | "dashboard" | "notifications" | "saved-searches" | "preferences";

function App({ apiClient = defaultApiClient }: AppProps) {
  const [activeView, setActiveView] = useState<AppView>("search");
  const [draft, setDraft] = useState<SearchFormState>(() => createDefaultFormState());
  const [query, setQuery] = useState<SearchQuery>(() => createDefaultQuery());
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [loadState, setLoadState] = useState<SearchLoadState>({ status: "loading" });
  const [formErrors, setFormErrors] = useState<readonly string[]>([]);
  const [view, setView] = useState<ViewMode>("grid");
  const [providers, setProviders] = useState<readonly ProviderInfo[]>([]);
  const [providersError, setProvidersError] = useState<string | null>(null);

  const [trackedByKey, setTrackedByKey] = useState<Record<string, number>>({});
  const [savingKeys, setSavingKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [saveErrors, setSaveErrors] = useState<Record<string, string>>({});
  const [selectedListing, setSelectedListing] = useState<NormalizedListing | null>(null);
  const [detailLoadingKey, setDetailLoadingKey] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailActionError, setDetailActionError] = useState<string | null>(null);
  const [recentViewWarning, setRecentViewWarning] = useState<string | null>(null);
  const [removingDetail, setRemovingDetail] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    apiClient
      .listProviders({ signal: controller.signal })
      .then((response) => {
        setProviders(response.providers);
        setProvidersError(null);
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setProvidersError(describeApiError(error).message);
      });
    return () => controller.abort();
  }, [apiClient]);

  useEffect(() => {
    const controller = new AbortController();
    setLoadState({ status: "loading" });
    apiClient
      .search(query, { signal: controller.signal })
      .then((response) => {
        setResults(response);
        setLoadState({ status: "success" });
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        const described = describeApiError(error);
        setResults(null);
        setLoadState({ status: "error", message: described.message, details: described.details });
      });
    return () => controller.abort();
  }, [apiClient, query]);

  const providerOptions = useMemo(() => {
    const ids = new Set<string>();
    for (const provider of providers) {
      if (provider.enabled) ids.add(provider.providerId);
    }
    for (const status of results?.providerStatuses ?? []) ids.add(status.providerId);
    for (const providerId of query.providerIds ?? []) ids.add(providerId);
    for (const providerId of draft.providerIds) ids.add(providerId);
    return Array.from(ids).sort();
  }, [providers, results, query.providerIds, draft.providerIds]);

  const activeChips = useMemo(() => getActiveFilterChips(query), [query]);
  const trackedKeys = useMemo(() => new Set(Object.keys(trackedByKey)), [trackedByKey]);

  const handleSubmit = useCallback(() => {
    const built = buildSearchQuery(draft, {
      sort: query.sort,
      page: 1,
      limit: query.limit,
    });
    if (!built.query) {
      setFormErrors(built.errors);
      return;
    }
    setFormErrors([]);
    setQuery(built.query);
  }, [draft, query.limit, query.sort]);

  const handleReset = useCallback(() => {
    setDraft(createDefaultFormState());
    setQuery(createDefaultQuery());
    setFormErrors([]);
  }, []);

  const handleSortChange = useCallback((sort: SearchSort) => {
    setQuery((current) => ({ ...current, sort, page: 1 }));
  }, []);

  const handlePageChange = useCallback((page: number) => {
    setQuery((current) => ({ ...current, page }));
  }, []);

  const handleRemoveFilter = useCallback((key: FilterChipKey) => {
    setDraft((current) => clearDraftFilter(current, key));
    setQuery((current) => clearQueryFilter(current, key));
    setFormErrors([]);
  }, []);

  const handleRetry = useCallback(() => {
    setQuery((current) => ({ ...current }));
  }, []);

  const handleNavigate = (nextView: AppView) => {
    setActiveView(nextView);
    if (nextView !== "search") {
      setSelectedListing(null);
      setDetailError(null);
      setDetailActionError(null);
      setRecentViewWarning(null);
    }
  };

  const handleSaveListing = async (listing: NormalizedListing | SearchListingResponse) => {
    const key = listingKey(listing);
    setSaveErrors((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    setDetailActionError(null);
    setSavingKeys((current) => new Set(current).add(key));
    try {
      const response = await apiClient.createTracked({
        providerId: listing.providerId,
        providerListingId: listing.providerListingId,
      });
      const tracked = response.tracked;
      const trackedKey = tracked.listing ? listingKey(tracked.listing) : key;
      setTrackedByKey((current) => ({
        ...current,
        [key]: tracked.id,
        [trackedKey]: tracked.id,
      }));
    } catch (error: unknown) {
      if (isAbortError(error)) return;
      const message = describeApiError(error).message;
      setSaveErrors((current) => ({ ...current, [key]: message }));
      if (selectedListing !== null && listingKey(selectedListing) === key) {
        setDetailActionError(message);
      }
    } finally {
      setSavingKeys((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    }
  };

  const handleOpenDetails = async (listing: SearchListingResponse) => {
    const key = listingKey(listing);
    setDetailError(null);
    setDetailActionError(null);
    setRecentViewWarning(null);
    setDetailLoadingKey(key);
    try {
      const [detail, tracked] = await Promise.all([
        apiClient.getListing(listing.providerId, listing.providerListingId),
        apiClient.listTracked(),
      ]);
      const nextTracked: Record<string, number> = {};
      for (const item of tracked.tracked) {
        if (item.listing !== null) nextTracked[listingKey(item.listing)] = item.id;
      }
      setTrackedByKey(nextTracked);
      setSelectedListing(detail.listing);
      try {
        await apiClient.recordRecentlyViewed(detail.listing);
      } catch (error: unknown) {
        if (!isAbortError(error)) {
          setRecentViewWarning(
            `Could not record recently viewed listing: ${describeApiError(error).message}`,
          );
        }
      }
    } catch (error: unknown) {
      if (isAbortError(error)) return;
      setDetailError(describeApiError(error).message);
    } finally {
      setDetailLoadingKey((current) => (current === key ? null : current));
    }
  };

  const handleRemoveFromDetail = async () => {
    if (selectedListing === null) return;
    const key = listingKey(selectedListing);
    const trackedId = trackedByKey[key];
    if (trackedId === undefined) return;
    setDetailActionError(null);
    setRemovingDetail(true);
    try {
      await apiClient.deleteTracked(trackedId);
      setTrackedByKey((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    } catch (error: unknown) {
      if (!isAbortError(error)) setDetailActionError(describeApiError(error).message);
    } finally {
      setRemovingDetail(false);
    }
  };

  const handleTrackedRemoved = useCallback((item: TrackedVehicle) => {
    if (item.listing === null) return;
    const key = listingKey(item.listing);
    setTrackedByKey((current) => {
      if (current[key] === undefined) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }, []);

  const selectedDetailSaved =
    selectedListing !== null && trackedByKey[listingKey(selectedListing)] !== undefined;
  const selectedDetailKey = selectedListing === null ? null : listingKey(selectedListing);

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header-inner">
          <div>
            <h1>CarTracker</h1>
            <p>Search, compare, and track normalized vehicle listings from multiple sources.</p>
          </div>
          <nav className="app-nav" aria-label="Main navigation">
            <button
              type="button"
              className={activeView === "search" ? "nav-button is-active" : "nav-button"}
              aria-pressed={activeView === "search"}
              onClick={() => handleNavigate("search")}
            >
              Find vehicles
            </button>
            <button
              type="button"
              className={activeView === "tracked" ? "nav-button is-active" : "nav-button"}
              aria-pressed={activeView === "tracked"}
              onClick={() => handleNavigate("tracked")}
            >
              Tracked vehicles
            </button>
            <button
              type="button"
              className={activeView === "dashboard" ? "nav-button is-active" : "nav-button"}
              aria-pressed={activeView === "dashboard"}
              onClick={() => handleNavigate("dashboard")}
            >
              Dashboard
            </button>
            <button
              type="button"
              className={activeView === "notifications" ? "nav-button is-active" : "nav-button"}
              aria-pressed={activeView === "notifications"}
              onClick={() => handleNavigate("notifications")}
            >
              Notifications
            </button>
            <button
              type="button"
              className={activeView === "saved-searches" ? "nav-button is-active" : "nav-button"}
              aria-pressed={activeView === "saved-searches"}
              onClick={() => handleNavigate("saved-searches")}
            >
              Saved searches
            </button>
            <button
              type="button"
              className={activeView === "preferences" ? "nav-button is-active" : "nav-button"}
              aria-pressed={activeView === "preferences"}
              onClick={() => handleNavigate("preferences")}
            >
              Preferences
            </button>
          </nav>
        </div>
      </header>

      {activeView === "tracked" && (
        <TrackedView
          apiClient={apiClient}
          onGoToSearch={() => handleNavigate("search")}
          onTrackedRemoved={handleTrackedRemoved}
        />
      )}

      {activeView === "dashboard" && <DashboardView apiClient={apiClient} />}
      {activeView === "notifications" && <NotificationsView apiClient={apiClient} />}
      {activeView === "saved-searches" && <SavedSearchesView apiClient={apiClient} />}
      {activeView === "preferences" && <PreferencesView apiClient={apiClient} />}

      {activeView === "search" && (
        <div className="app-layout">
          <aside className="sidebar" aria-label="Search filters">
            <SearchForm
              draft={draft}
              providers={providerOptions}
              providersError={providersError}
              errors={formErrors}
              onChange={setDraft}
              onSubmit={handleSubmit}
              onReset={handleReset}
            />
            <ActiveFilters chips={activeChips} onRemove={handleRemoveFilter} />
          </aside>

          <main className="results-area" aria-label="Search results">
            {selectedListing !== null && (
              <ListingDetailPanel
                listing={selectedListing}
                saved={selectedDetailSaved}
                saving={selectedDetailKey !== null && savingKeys.has(selectedDetailKey)}
                removing={removingDetail}
                actionError={detailActionError}
                recentViewWarning={recentViewWarning}
                onClose={() => {
                  setSelectedListing(null);
                  setDetailActionError(null);
                  setRecentViewWarning(null);
                }}
                onSave={() => {
                  void handleSaveListing(selectedListing);
                }}
                onRemove={() => {
                  void handleRemoveFromDetail();
                }}
              />
            )}
            {detailError && (
              <p className="inline-error" role="alert">
                Could not load listing details: {detailError}
              </p>
            )}
            <ResultsToolbar
              sort={query.sort}
              view={view}
              onSortChange={handleSortChange}
              onViewChange={setView}
            />
            <ResultsView
              loadState={loadState}
              results={results}
              view={view}
              trackedKeys={trackedKeys}
              savingKeys={savingKeys}
              detailLoadingKey={detailLoadingKey}
              saveErrors={saveErrors}
              onPageChange={handlePageChange}
              onRetry={handleRetry}
              onSaveListing={(listing) => {
                void handleSaveListing(listing);
              }}
              onOpenDetails={(listing) => {
                void handleOpenDetails(listing);
              }}
            />
          </main>
        </div>
      )}
    </div>
  );
}

export default App;
