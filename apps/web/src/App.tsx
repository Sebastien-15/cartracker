import type { ProviderInfo, SearchQuery, SearchResponse, SearchSort } from "@cartracker/domain";
import { useCallback, useEffect, useMemo, useState } from "react";
import { type ApiClient, createApiClient, describeApiError, isAbortError } from "./api/client.ts";
import { ActiveFilters } from "./components/ActiveFilters.tsx";
import { ResultsToolbar, type ViewMode } from "./components/ResultsToolbar.tsx";
import { type SearchLoadState, ResultsView } from "./components/ResultsView.tsx";
import { SearchForm } from "./components/SearchForm.tsx";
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

function App({ apiClient = defaultApiClient }: AppProps) {
  const [draft, setDraft] = useState<SearchFormState>(() => createDefaultFormState());
  const [query, setQuery] = useState<SearchQuery>(() => createDefaultQuery());
  const [results, setResults] = useState<SearchResponse | null>(null);
  const [loadState, setLoadState] = useState<SearchLoadState>({ status: "loading" });
  const [formErrors, setFormErrors] = useState<readonly string[]>([]);
  const [view, setView] = useState<ViewMode>("grid");
  const [providers, setProviders] = useState<readonly ProviderInfo[]>([]);
  const [providersError, setProvidersError] = useState<string | null>(null);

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

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header-inner">
          <div>
            <h1>CarTracker</h1>
            <p>Search normalized vehicle listings from multiple sources in one place.</p>
          </div>
        </div>
      </header>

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
            onPageChange={handlePageChange}
            onRetry={handleRetry}
          />
        </main>
      </div>
    </div>
  );
}

export default App;
