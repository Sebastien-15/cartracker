import type {
  DashboardResponse,
  RecentlyViewedItem,
  TrackedListing,
  TrackedVehicleSpec,
} from "@cartracker/domain";
import { useEffect, useState, type ReactNode } from "react";
import { describeApiError, isAbortError, type ApiClient } from "../api/client.ts";
import {
  formatChangeType,
  formatDate,
  formatDateTime,
  formatPrice,
  formatProviderName,
  formatVehicleTitle,
} from "../search/format.ts";

export interface DashboardViewProps {
  apiClient: ApiClient;
}

function listingVehicleTitle(vehicle: TrackedVehicleSpec | null, listing: TrackedListing | null) {
  if (vehicle !== null) return formatVehicleTitle(vehicle);
  if (listing !== null) return `Listing ${listing.providerListingId}`;
  return "Unavailable listing";
}

function DashboardSection({
  title,
  emptyMessage,
  children,
}: {
  title: string;
  emptyMessage: string;
  children: ReactNode;
}) {
  return (
    <section className="dashboard-section" aria-label={title}>
      <h3>{title}</h3>
      {children ? children : <p className="muted-text">{emptyMessage}</p>}
    </section>
  );
}

function RecentlyViewedList({ items }: { items: readonly RecentlyViewedItem[] }) {
  return (
    <ul className="dashboard-list">
      {items.map((item) => (
        <li key={item.id}>
          <div>
            <strong>{formatVehicleTitle(item.vehicle)}</strong>
            <span className="muted-text"> — {formatProviderName(item.listing.providerId)}</span>
          </div>
          <div className="dashboard-meta">
            <span>{formatDateTime(item.viewedAt)}</span>
            {item.listing.listingUrl && (
              <a
                className="listing-link"
                href={item.listing.listingUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open listing
                <span className="visually-hidden"> (opens in a new tab)</span>
              </a>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function DashboardView({ apiClient }: DashboardViewProps) {
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    void reloadToken;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    apiClient
      .getDashboard({ signal: controller.signal })
      .then((response) => {
        setDashboard(response);
        setLoading(false);
      })
      .catch((caught: unknown) => {
        if (isAbortError(caught)) return;
        setError(describeApiError(caught).message);
        setLoading(false);
      });
    return () => controller.abort();
  }, [apiClient, reloadToken]);

  if (loading) {
    return (
      <section className="page-panel" aria-busy="true">
        <p className="loading-state" role="status">
          Loading dashboard…
        </p>
      </section>
    );
  }

  if (error !== null || dashboard === null) {
    return (
      <section className="page-panel">
        <div className="error-state" role="alert">
          <h2>Could not load the dashboard</h2>
          <p>{error ?? "The dashboard response was empty."}</p>
          <button
            type="button"
            className="primary-button"
            onClick={() => setReloadToken((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      </section>
    );
  }

  const { summary, recentlyViewed, recentlyAddedListings, priceReductions } = dashboard;
  const { availabilityChanges, savedSearches, recentNotifications } = dashboard;

  return (
    <section className="page-panel" aria-label="Dashboard">
      <div className="dashboard-summary">
        <div className="summary-card">
          <span className="summary-label">Tracked vehicles</span>
          <strong className="summary-value">{summary.trackedCount}</strong>
        </div>
      </div>

      <div className="dashboard-grid">
        <DashboardSection title="Recently viewed" emptyMessage="No recently viewed listings yet.">
          {recentlyViewed.length > 0 && <RecentlyViewedList items={recentlyViewed} />}
        </DashboardSection>

        <DashboardSection title="Recently added listings" emptyMessage="No listings observed yet.">
          {recentlyAddedListings.length > 0 && (
            <ul className="dashboard-list">
              {recentlyAddedListings.map((entry) => (
                <li key={`${entry.listing.id}`}>
                  <div>
                    <strong>{formatVehicleTitle(entry.vehicle)}</strong>
                    <span className="muted-text">
                      {" "}
                      — {formatProviderName(entry.listing.providerId)}
                    </span>
                  </div>
                  <div className="dashboard-meta">
                    <span>{formatPrice(entry.listing.currentPriceCents)}</span>
                    <span>First observed {formatDate(entry.listing.firstObservedAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DashboardSection>

        <DashboardSection title="Price reductions" emptyMessage="No price reductions recorded yet.">
          {priceReductions.length > 0 && (
            <ul className="dashboard-list">
              {priceReductions.map((reduction) => (
                <li key={reduction.id}>
                  <div>
                    <strong>{listingVehicleTitle(reduction.vehicle, reduction.listing)}</strong>
                  </div>
                  <div className="dashboard-meta">
                    <span>
                      {formatPrice(reduction.oldValueCents)} →{" "}
                      {formatPrice(reduction.newValueCents)}
                    </span>
                    <span>{formatDate(reduction.detectedAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DashboardSection>

        <DashboardSection
          title="Listing availability changes"
          emptyMessage="No availability changes recorded yet."
        >
          {availabilityChanges.length > 0 && (
            <ul className="dashboard-list">
              {availabilityChanges.map((change) => (
                <li key={change.id}>
                  <div>
                    <strong>{listingVehicleTitle(change.vehicle, change.listing)}</strong>
                  </div>
                  <div className="dashboard-meta">
                    <span>{formatChangeType(change.changeType)}</span>
                    <span>{formatDate(change.detectedAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DashboardSection>

        <DashboardSection title="Saved searches" emptyMessage="No saved searches yet.">
          {savedSearches.length > 0 && (
            <ul className="dashboard-list">
              {savedSearches.map((search) => (
                <li key={search.id}>
                  <div>
                    <strong>{search.name}</strong>
                  </div>
                  <div className="dashboard-meta">
                    <span>Created {formatDate(search.createdAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DashboardSection>

        <DashboardSection title="Recent notifications" emptyMessage="No notifications yet.">
          {recentNotifications.length > 0 && (
            <ul className="dashboard-list">
              {recentNotifications.map((notification) => (
                <li key={notification.id}>
                  <div>
                    <strong>{formatChangeType(notification.type)}</strong>
                    <span className="muted-text"> — {notification.channel}</span>
                  </div>
                  <div className="dashboard-meta">
                    <span>{formatDateTime(notification.createdAt)}</span>
                    {notification.readAt === null ? (
                      <span>Unread</span>
                    ) : (
                      <span>Read {formatDateTime(notification.readAt)}</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DashboardSection>
      </div>
    </section>
  );
}
