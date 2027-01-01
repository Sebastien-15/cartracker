import {
  TRACKING_STATUS_VALUES,
  type CompareTrackedResponse,
  type TrackedHistoryResponse,
  type TrackedVehicle,
  type TrackingStatus,
  type UpdateTrackedVehicleRequest,
} from "@cartracker/domain";
import { useCallback, useEffect, useState } from "react";
import { describeApiError, isAbortError, type ApiClient } from "../api/client.ts";
import {
  displayText,
  formatChangeType,
  formatComparisonValue,
  formatCondition,
  formatDate,
  formatDateTime,
  formatMileage,
  formatPrice,
  formatProviderName,
  formatStoredListingStatus,
  formatVehicleTitle,
} from "../search/format.ts";

type HistoryState =
  | { status: "loading" }
  | { status: "success"; data: TrackedHistoryResponse }
  | { status: "error"; message: string };

export interface TrackedViewProps {
  apiClient: ApiClient;
  onGoToSearch?: () => void;
  onTrackedRemoved?: (item: TrackedVehicle) => void;
}

interface TrackedVehicleCardProps {
  item: TrackedVehicle;
  history: HistoryState | undefined;
  selected: boolean;
  onToggleSelected: (id: number) => void;
  onUpdate: (id: number, patch: UpdateTrackedVehicleRequest) => Promise<void>;
  onRemove: (item: TrackedVehicle) => Promise<void>;
}

function TrackedVehicleCard({
  item,
  history,
  selected,
  onToggleSelected,
  onUpdate,
  onRemove,
}: TrackedVehicleCardProps) {
  const [notesDraft, setNotesDraft] = useState(item.notes ?? "");
  const [busyAction, setBusyAction] = useState<"notes" | "status" | "remove" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setNotesDraft(item.notes ?? "");
  }, [item.notes]);

  const title = formatVehicleTitle(item.vehicle);
  const listing = item.listing;

  const handleStatusChange = async (status: TrackingStatus) => {
    setActionError(null);
    setBusyAction("status");
    try {
      await onUpdate(item.id, { status });
    } catch (error: unknown) {
      setActionError(describeApiError(error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveNotes = async () => {
    setActionError(null);
    setBusyAction("notes");
    try {
      await onUpdate(item.id, { notes: notesDraft });
    } catch (error: unknown) {
      setActionError(describeApiError(error).message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleRemove = async () => {
    setActionError(null);
    setBusyAction("remove");
    try {
      await onRemove(item);
    } catch (error: unknown) {
      setActionError(describeApiError(error).message);
      setBusyAction(null);
    }
  };

  return (
    <article className="tracked-card" aria-label={title} data-testid={`tracked-${item.id}`}>
      <div className="tracked-card-header">
        <div className="tracked-title">
          <label className="tracked-select">
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelected(item.id)}
              aria-label={`Select ${title} for comparison`}
            />
            <span>Compare</span>
          </label>
          <h3>{title}</h3>
          <p className="tracked-source">
            {listing
              ? `${formatProviderName(listing.providerId)} (${listing.providerId})`
              : "No provider listing linked"}
          </p>
        </div>
        <div className="tracked-price">
          <span>{formatPrice(listing?.currentPriceCents ?? null)}</span>
          {listing?.previousPriceCents !== null &&
            listing?.previousPriceCents !== undefined &&
            listing.previousPriceCents !== listing.currentPriceCents && (
              <span className="previous-price">
                Previous {formatPrice(listing.previousPriceCents)}
              </span>
            )}
        </div>
      </div>

      {actionError && (
        <p className="inline-error" role="alert">
          {actionError}
        </p>
      )}

      <div className="tracked-controls">
        <div className="field">
          <label htmlFor={`tracked-status-${item.id}`}>Tracking status</label>
          <select
            id={`tracked-status-${item.id}`}
            value={item.status}
            disabled={busyAction !== null}
            onChange={(event) => {
              void handleStatusChange(event.target.value as TrackingStatus);
            }}
          >
            {TRACKING_STATUS_VALUES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </select>
        </div>
        <div className="field tracked-notes">
          <label htmlFor={`tracked-notes-${item.id}`}>Notes</label>
          <textarea
            id={`tracked-notes-${item.id}`}
            rows={2}
            maxLength={2000}
            value={notesDraft}
            onChange={(event) => setNotesDraft(event.target.value)}
          />
          <button
            type="button"
            className="secondary-button"
            disabled={busyAction !== null}
            onClick={() => {
              void handleSaveNotes();
            }}
          >
            {busyAction === "notes" ? "Saving notes…" : "Save notes"}
          </button>
        </div>
      </div>

      <dl className="tracked-specs">
        <div>
          <dt>Mileage</dt>
          <dd>{formatMileage(listing?.mileage ?? null)}</dd>
        </div>
        <div>
          <dt>Condition</dt>
          <dd>{formatCondition(listing?.condition ?? null)}</dd>
        </div>
        <div>
          <dt>Listing status</dt>
          <dd>{formatStoredListingStatus(listing?.status ?? null)}</dd>
        </div>
        <div>
          <dt>Last checked</dt>
          <dd>
            {listing === null
              ? "No listing linked"
              : listing.lastCheckedAt === null
                ? "Not checked yet"
                : formatDateTime(listing.lastCheckedAt)}
          </dd>
        </div>
        <div>
          <dt>Last check outcome</dt>
          <dd>
            {listing?.lastCheckOutcome === null || listing?.lastCheckOutcome === undefined
              ? "Not available"
              : formatChangeType(listing.lastCheckOutcome)}
          </dd>
        </div>
        <div>
          <dt>Location</dt>
          <dd>
            {listing === null
              ? displayText(null)
              : displayText(
                  [listing.city, listing.state, listing.postalCode]
                    .filter((part): part is string => part !== null && part.trim() !== "")
                    .join(", "),
                )}
          </dd>
        </div>
      </dl>

      <div className="tracked-links">
        {listing?.listingUrl ? (
          <a
            className="listing-link"
            href={listing.listingUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            View original listing
            <span className="visually-hidden"> (opens in a new tab)</span>
          </a>
        ) : (
          <span className="muted-text">Original listing link not available</span>
        )}
        <button
          type="button"
          className="danger-button"
          disabled={busyAction !== null}
          onClick={() => {
            void handleRemove();
          }}
        >
          {busyAction === "remove" ? "Removing…" : "Remove from tracking"}
        </button>
      </div>

      <section className="tracked-history" aria-label={`History for ${title}`}>
        <h4>Price history and changes</h4>
        {history === undefined || history.status === "loading" ? (
          <p className="muted-text">Loading price history…</p>
        ) : history.status === "error" ? (
          <p className="inline-error" role="alert">
            {history.message}
          </p>
        ) : (
          <>
            {history.data.priceHistory.length === 0 ? (
              <p className="muted-text">No price history recorded yet.</p>
            ) : (
              <ul className="history-list">
                {history.data.priceHistory.map((entry) => (
                  <li key={entry.id}>
                    <span>{formatDate(entry.observedAt)}</span>
                    <strong>{formatPrice(entry.priceCents)}</strong>
                  </li>
                ))}
              </ul>
            )}
            {history.data.changeEvents.length === 0 ? (
              <p className="muted-text">No listing changes recorded yet.</p>
            ) : (
              <ul className="history-list">
                {history.data.changeEvents.map((event) => (
                  <li key={event.id}>
                    <span>{formatDate(event.detectedAt)}</span>
                    <strong>{formatChangeType(event.changeType)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </article>
  );
}

export function TrackedView({ apiClient, onGoToSearch, onTrackedRemoved }: TrackedViewProps) {
  const [items, setItems] = useState<TrackedVehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [histories, setHistories] = useState<Record<number, HistoryState>>({});
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [comparison, setComparison] = useState<CompareTrackedResponse | null>(null);
  const [comparisonLoading, setComparisonLoading] = useState(false);
  const [comparisonError, setComparisonError] = useState<string | null>(null);

  useEffect(() => {
    void reloadToken;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    apiClient
      .listTracked({ signal: controller.signal })
      .then((response) => {
        setItems(response.tracked);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setLoadError(describeApiError(error).message);
        setLoading(false);
      });
    return () => controller.abort();
  }, [apiClient, reloadToken]);

  const idsKey = items.map((item) => item.id).join(",");
  useEffect(() => {
    if (idsKey === "") {
      setHistories({});
      return;
    }
    const controller = new AbortController();
    const ids = idsKey.split(",").map(Number);
    for (const id of ids) {
      setHistories((current) => ({ ...current, [id]: { status: "loading" } }));
      apiClient
        .getTrackedHistory(id, { signal: controller.signal })
        .then((data) => {
          setHistories((current) => ({ ...current, [id]: { status: "success", data } }));
        })
        .catch((error: unknown) => {
          if (isAbortError(error)) return;
          setHistories((current) => ({
            ...current,
            [id]: { status: "error", message: describeApiError(error).message },
          }));
        });
    }
    return () => controller.abort();
  }, [apiClient, idsKey]);

  const handleUpdate = useCallback(
    async (id: number, patch: UpdateTrackedVehicleRequest) => {
      const response = await apiClient.updateTracked(id, patch);
      setItems((current) => current.map((item) => (item.id === id ? response.tracked : item)));
    },
    [apiClient],
  );

  const handleRemove = useCallback(
    async (item: TrackedVehicle) => {
      await apiClient.deleteTracked(item.id);
      setItems((current) => current.filter((candidate) => candidate.id !== item.id));
      setSelectedIds((current) => {
        const next = new Set(current);
        next.delete(item.id);
        return next;
      });
      setComparison((current) =>
        current === null
          ? null
          : {
              items: current.items.filter((candidate) => candidate.id !== item.id),
              rows: current.rows.map((row) => ({
                ...row,
                values: row.values.filter((_value, index) => current.items[index]?.id !== item.id),
              })),
            },
      );
      onTrackedRemoved?.(item);
    },
    [apiClient, onTrackedRemoved],
  );

  const toggleSelected = useCallback((id: number) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const orderedSelectedIds = items
    .filter((item) => selectedIds.has(item.id))
    .map((item) => item.id);

  const handleCompare = async () => {
    if (orderedSelectedIds.length < 2) return;
    setComparisonError(null);
    setComparisonLoading(true);
    try {
      const response = await apiClient.compareTracked(orderedSelectedIds);
      setComparison(response);
    } catch (error: unknown) {
      setComparisonError(describeApiError(error).message);
    } finally {
      setComparisonLoading(false);
    }
  };

  if (loading) {
    return (
      <section className="page-panel" aria-busy="true">
        <p className="loading-state" role="status">
          Loading tracked vehicles…
        </p>
      </section>
    );
  }

  if (loadError !== null) {
    return (
      <section className="page-panel">
        <div className="error-state" role="alert">
          <h2>Could not load tracked vehicles</h2>
          <p>{loadError}</p>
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

  if (items.length === 0) {
    return (
      <section className="page-panel">
        <div className="empty-state">
          <p>No tracked vehicles yet. Save a listing from search results to start tracking it.</p>
          {onGoToSearch && (
            <button type="button" className="primary-button" onClick={onGoToSearch}>
              Back to search
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="page-panel" aria-label="Tracked vehicles">
      <div className="comparison-toolbar">
        <h2>Tracked vehicles ({items.length})</h2>
        <div className="comparison-actions">
          <span className="muted-text">{orderedSelectedIds.length} selected for comparison</span>
          <button
            type="button"
            className="primary-button"
            disabled={orderedSelectedIds.length < 2 || comparisonLoading}
            onClick={() => {
              void handleCompare();
            }}
          >
            {comparisonLoading ? "Comparing…" : "Compare selected"}
          </button>
        </div>
      </div>

      {comparisonError && (
        <p className="inline-error" role="alert">
          {comparisonError}
        </p>
      )}

      {comparison && comparison.items.length >= 2 && (
        <section className="comparison-panel" aria-label="Tracked vehicle comparison">
          <div className="comparison-heading">
            <h3>Side-by-side comparison</h3>
            <button type="button" className="secondary-button" onClick={() => setComparison(null)}>
              Clear comparison
            </button>
          </div>
          <div className="table-scroll">
            <table className="comparison-table">
              <thead>
                <tr>
                  <th scope="col">Attribute</th>
                  {comparison.items.map((comparisonItem) => (
                    <th key={comparisonItem.id} scope="col">
                      {formatVehicleTitle(comparisonItem.vehicle)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {comparison.rows.map((row) => (
                  <tr key={row.key}>
                    <th scope="row">{row.label}</th>
                    {comparison.items.map((comparisonItem, index) => (
                      <td key={comparisonItem.id}>
                        {formatComparisonValue(row.format, row.values[index] ?? null)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="tracked-list">
        {items.map((item) => (
          <TrackedVehicleCard
            key={item.id}
            item={item}
            history={histories[item.id]}
            selected={selectedIds.has(item.id)}
            onToggleSelected={toggleSelected}
            onUpdate={handleUpdate}
            onRemove={handleRemove}
          />
        ))}
      </div>
    </section>
  );
}
