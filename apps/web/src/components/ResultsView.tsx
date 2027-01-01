import type { SearchListingResponse, SearchResponse } from "@cartracker/domain";
import { formatProviderName } from "../search/format.ts";
import { ListingCard } from "./ListingCard.tsx";
import type { ViewMode } from "./ResultsToolbar.tsx";

export type SearchLoadState =
  | { status: "loading" }
  | { status: "success" }
  | { status: "error"; message: string; details: readonly string[] };

export function listingKey(listing: { providerId: string; providerListingId: string }): string {
  return `${listing.providerId}:${listing.providerListingId}`;
}

export interface ResultsViewProps {
  loadState: SearchLoadState;
  results: SearchResponse | null;
  view: ViewMode;
  trackedKeys?: ReadonlySet<string>;
  savingKeys?: ReadonlySet<string>;
  detailLoadingKey?: string | null;
  saveErrors?: Readonly<Record<string, string>>;
  onPageChange: (page: number) => void;
  onRetry: () => void;
  onSaveListing?: ((listing: SearchListingResponse) => void) | undefined;
  onOpenDetails?: ((listing: SearchListingResponse) => void) | undefined;
}

export function ResultsView({
  loadState,
  results,
  view,
  trackedKeys,
  savingKeys,
  detailLoadingKey = null,
  saveErrors,
  onPageChange,
  onRetry,
  onSaveListing,
  onOpenDetails,
}: ResultsViewProps) {
  if (loadState.status === "loading") {
    return (
      <section className="results-panel" aria-busy="true">
        <p className="loading-state" role="status">
          Searching listings…
        </p>
      </section>
    );
  }

  if (loadState.status === "error") {
    return (
      <section className="results-panel">
        <div className="error-state" role="alert">
          <h2>Could not load listings</h2>
          <p>{loadState.message}</p>
          {loadState.details.length > 0 && (
            <ul>
              {loadState.details.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          )}
          <button type="button" className="primary-button" onClick={onRetry}>
            Try again
          </button>
        </div>
      </section>
    );
  }

  if (!results) {
    return (
      <section className="results-panel">
        <p className="empty-state" role="status">
          No listings have been loaded.
        </p>
      </section>
    );
  }

  const failedProviders = results.providerStatuses.filter((status) => status.outcome !== "ok");
  const totalPages = Math.max(1, Math.ceil(results.total / results.limit));
  const firstResult = results.total === 0 ? 0 : (results.page - 1) * results.limit + 1;
  const lastResult = Math.min(results.page * results.limit, results.total);

  return (
    <section className="results-panel" aria-label="Listings">
      {failedProviders.length > 0 && (
        <div className="provider-warning" role="alert">
          <p>
            <strong>Some sources could not be queried.</strong> Results from the available sources
            are shown below.
          </p>
          <ul>
            {failedProviders.map((status) => (
              <li key={status.providerId}>
                <strong>{formatProviderName(status.providerId)}</strong> ({status.providerId}):{" "}
                {status.outcome}
                {status.message ? ` — ${status.message}` : ""}
              </li>
            ))}
          </ul>
        </div>
      )}

      {results.total === 0 ? (
        <p className="empty-state" role="status">
          No listings match your filters. Try widening your search or removing a filter.
        </p>
      ) : (
        <>
          <p className="results-summary" role="status">
            Showing {firstResult}–{lastResult} of {results.total} listing
            {results.total === 1 ? "" : "s"}
          </p>
          <div
            className={view === "grid" ? "results-grid" : "results-list"}
            data-view={view}
            data-testid="results-container"
          >
            {results.listings.map((listing) => {
              const key = listingKey(listing);
              return (
                <ListingCard
                  key={key}
                  listing={listing}
                  layout={view}
                  saved={trackedKeys?.has(key) ?? false}
                  saving={savingKeys?.has(key) ?? false}
                  loadingDetails={detailLoadingKey === key}
                  saveError={saveErrors?.[key] ?? null}
                  onSave={onSaveListing ? () => onSaveListing(listing) : undefined}
                  onOpenDetails={onOpenDetails ? () => onOpenDetails(listing) : undefined}
                />
              );
            })}
          </div>
        </>
      )}

      {results.total > 0 && (
        <nav className="pagination" aria-label="Search results pagination">
          <button
            type="button"
            className="secondary-button"
            disabled={results.page <= 1}
            onClick={() => onPageChange(results.page - 1)}
          >
            Previous
          </button>
          <span className="page-indicator">
            Page {results.page} of {totalPages}
          </span>
          <button
            type="button"
            className="secondary-button"
            disabled={results.page >= totalPages}
            onClick={() => onPageChange(results.page + 1)}
          >
            Next
          </button>
        </nav>
      )}
    </section>
  );
}
