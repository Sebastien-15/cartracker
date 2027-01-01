import {
  US_STATE_CODES,
  savedSearchCriteriaSchema,
  type SavedSearch,
  type SavedSearchCheckResponse,
} from "@cartracker/domain";
import type { ChangeEvent, FormEvent } from "react";
import { useEffect, useState } from "react";
import { describeApiError, isAbortError, type ApiClient } from "../api/client.ts";
import {
  BODY_STYLE_LABELS,
  CONDITION_LABELS,
  DRIVETRAIN_LABELS,
  FUEL_TYPE_LABELS,
  TRANSMISSION_LABELS,
  formatDate,
  formatMileage,
  formatPrice,
  formatProviderName,
} from "../search/format.ts";
import {
  buildSearchQuery,
  createDefaultFormState,
  type SearchFormState,
} from "../search/filters.ts";

export interface SavedSearchesViewProps {
  apiClient: ApiClient;
}

function textValue(criteria: Record<string, unknown>, key: string): string | null {
  const value = criteria[key];
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function numberValue(criteria: Record<string, unknown>, key: string): number | null {
  const value = criteria[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function describeCriteria(criteria: Record<string, unknown>): string {
  const parts: string[] = [];
  const make = textValue(criteria, "make");
  const model = textValue(criteria, "model");
  if (make !== null) parts.push(`Make: ${make}`);
  if (model !== null) parts.push(`Model: ${model}`);
  const minYear = numberValue(criteria, "minYear");
  const maxYear = numberValue(criteria, "maxYear");
  if (minYear !== null || maxYear !== null) {
    parts.push(`Year: ${minYear ?? "any"}–${maxYear ?? "any"}`);
  }
  const minPrice = numberValue(criteria, "minPrice");
  const maxPrice = numberValue(criteria, "maxPrice");
  if (minPrice !== null || maxPrice !== null) {
    parts.push(
      `Price: ${minPrice === null ? "any" : formatPrice(minPrice)}–${maxPrice === null ? "any" : formatPrice(maxPrice)}`,
    );
  }
  const maxMileage = numberValue(criteria, "maxMileage");
  if (maxMileage !== null) parts.push(`Max mileage: ${formatMileage(maxMileage)}`);
  for (const [key, label] of [
    ["condition", "Condition"],
    ["transmission", "Transmission"],
    ["drivetrain", "Drivetrain"],
    ["fuelType", "Fuel type"],
    ["bodyStyle", "Body style"],
  ] as const) {
    const value = textValue(criteria, key);
    if (value !== null) parts.push(`${label}: ${value.replaceAll("_", " ")}`);
  }
  const location = criteria.location;
  if (typeof location === "object" && location !== null && !Array.isArray(location)) {
    const record = location as Record<string, unknown>;
    const locationParts = [
      textValue(record, "city"),
      textValue(record, "state"),
      textValue(record, "postalCode"),
    ].filter((part): part is string => part !== null);
    if (locationParts.length > 0) {
      const radius = numberValue(criteria, "radiusMiles");
      parts.push(
        `Location: ${locationParts.join(", ")}${radius !== null ? ` (${radius} mi)` : ""}`,
      );
    }
  }
  if (parts.length === 0) return "Any listing";
  return parts.join(" · ");
}

function optionEntries(labels: Record<string, string>): Array<[string, string]> {
  return Object.entries(labels);
}

export function SavedSearchesView({ apiClient }: SavedSearchesViewProps) {
  const [savedSearches, setSavedSearches] = useState<SavedSearch[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deletingIds, setDeletingIds] = useState<ReadonlySet<number>>(() => new Set());
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<SavedSearchCheckResponse | null>(null);

  const [name, setName] = useState("");
  const [draft, setDraft] = useState<SearchFormState>(() => createDefaultFormState());
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void reloadToken;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    apiClient
      .listSavedSearches({ signal: controller.signal })
      .then((response) => {
        setSavedSearches(response.savedSearches);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (isAbortError(error)) return;
        setLoadError(describeApiError(error).message);
        setLoading(false);
      });
    return () => controller.abort();
  }, [apiClient, reloadToken]);

  const updateField = <K extends keyof SearchFormState>(key: K, value: SearchFormState[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };

  const updateText =
    (key: keyof SearchFormState) =>
    (event: ChangeEvent<HTMLInputElement>): void => {
      updateField(key, event.target.value);
    };

  const updateSelect =
    (key: keyof SearchFormState) =>
    (event: ChangeEvent<HTMLSelectElement>): void => {
      updateField(key, event.target.value);
    };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setActionError(null);
    setCheckResult(null);
    const errors: string[] = [];
    const trimmedName = name.trim();
    if (trimmedName.length === 0) errors.push("Name is required.");
    const built = buildSearchQuery(draft, {
      sort: "date_listed_desc",
      page: 1,
      limit: 20,
    });
    errors.push(...built.errors);
    if (errors.length > 0 || built.query === null) {
      setFormErrors(errors.length > 0 ? errors : ["Check the saved search criteria."]);
      return;
    }
    const criteriaRecord: Record<string, unknown> = { ...built.query };
    delete criteriaRecord.sort;
    delete criteriaRecord.page;
    delete criteriaRecord.limit;
    const parsedCriteria = savedSearchCriteriaSchema.safeParse(criteriaRecord);
    if (!parsedCriteria.success) {
      setFormErrors(
        parsedCriteria.error.issues.map((issue) => {
          const path = issue.path.join(".");
          return path === "" ? issue.message : `${path}: ${issue.message}`;
        }),
      );
      return;
    }
    setFormErrors([]);
    setSubmitting(true);
    try {
      const response = await apiClient.createSavedSearch({
        name: trimmedName,
        criteria: parsedCriteria.data,
      });
      setSavedSearches((current) => [...current, response.savedSearch]);
      setName("");
      setDraft(createDefaultFormState());
    } catch (error: unknown) {
      const described = describeApiError(error);
      setFormErrors([described.message, ...described.details]);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: number) => {
    setActionError(null);
    setDeletingIds((current) => new Set(current).add(id));
    try {
      await apiClient.deleteSavedSearch(id);
      setSavedSearches((current) => current.filter((item) => item.id !== id));
    } catch (error: unknown) {
      setActionError(describeApiError(error).message);
    } finally {
      setDeletingIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  };

  const handleCheck = async () => {
    setActionError(null);
    setChecking(true);
    try {
      const response = await apiClient.checkSavedSearches();
      setCheckResult(response);
    } catch (error: unknown) {
      setActionError(describeApiError(error).message);
    } finally {
      setChecking(false);
    }
  };

  if (loading) {
    return (
      <section className="page-panel" aria-busy="true">
        <p className="loading-state" role="status">
          Loading saved searches…
        </p>
      </section>
    );
  }

  if (loadError !== null) {
    return (
      <section className="page-panel">
        <div className="error-state" role="alert">
          <h2>Could not load saved searches</h2>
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

  return (
    <section className="page-panel" aria-label="Saved searches">
      <div className="page-panel-heading">
        <div>
          <h2>Saved searches</h2>
          <p className="muted-text">
            Save filter criteria and get a one-time in-app notification for each new match.
          </p>
        </div>
        <button
          type="button"
          className="secondary-button"
          disabled={checking || savedSearches.length === 0}
          onClick={() => {
            void handleCheck();
          }}
        >
          {checking ? "Checking…" : "Check for new matches"}
        </button>
      </div>

      {actionError && (
        <p className="inline-error" role="alert">
          {actionError}
        </p>
      )}

      {checkResult !== null && (
        <div className="provider-warning" role="status">
          <p>
            Checked {checkResult.results.length} saved search
            {checkResult.results.length === 1 ? "" : "es"}.
          </p>
          {checkResult.results.length > 0 && (
            <ul>
              {checkResult.results.map((result) => (
                <li key={result.savedSearchId}>
                  {result.savedSearchName}: {result.matchedListings} matching listing
                  {result.matchedListings === 1 ? "" : "s"}, {result.notificationsCreated} new
                  notification{result.notificationsCreated === 1 ? "" : "s"}.
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <form className="saved-search-form" aria-label="Create saved search" onSubmit={handleCreate}>
        <h3>Create a saved search</h3>
        {formErrors.length > 0 && (
          <div className="form-errors" role="alert">
            <p>Check the saved search details:</p>
            <ul>
              {formErrors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="form-grid">
          <div className="field field-wide">
            <label htmlFor="saved-search-name">Name</label>
            <input
              id="saved-search-name"
              type="text"
              maxLength={100}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Camry under $25k"
            />
          </div>
          <div className="field">
            <label htmlFor="saved-search-make">Make</label>
            <input
              id="saved-search-make"
              type="text"
              maxLength={100}
              value={draft.make}
              onChange={updateText("make")}
            />
          </div>
          <div className="field">
            <label htmlFor="saved-search-model">Model</label>
            <input
              id="saved-search-model"
              type="text"
              maxLength={100}
              value={draft.model}
              onChange={updateText("model")}
            />
          </div>
          <div className="field">
            <label htmlFor="saved-search-max-price">Max price (USD)</label>
            <input
              id="saved-search-max-price"
              type="number"
              min={0}
              step="0.01"
              value={draft.maxPrice}
              onChange={updateText("maxPrice")}
            />
          </div>
          <div className="field">
            <label htmlFor="saved-search-max-mileage">Max mileage (miles)</label>
            <input
              id="saved-search-max-mileage"
              type="number"
              min={0}
              step={1}
              value={draft.maxMileage}
              onChange={updateText("maxMileage")}
            />
          </div>
          <div className="field">
            <label htmlFor="saved-search-min-year">Min year</label>
            <input
              id="saved-search-min-year"
              type="number"
              min={1900}
              max={2100}
              step={1}
              value={draft.minYear}
              onChange={updateText("minYear")}
            />
          </div>
          <div className="field">
            <label htmlFor="saved-search-max-year">Max year</label>
            <input
              id="saved-search-max-year"
              type="number"
              min={1900}
              max={2100}
              step={1}
              value={draft.maxYear}
              onChange={updateText("maxYear")}
            />
          </div>
          <div className="field">
            <label htmlFor="saved-search-condition">Condition</label>
            <select
              id="saved-search-condition"
              value={draft.condition}
              onChange={updateSelect("condition")}
            >
              <option value="">Any condition</option>
              {optionEntries(CONDITION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="saved-search-body-style">Body style</label>
            <select
              id="saved-search-body-style"
              value={draft.bodyStyle}
              onChange={updateSelect("bodyStyle")}
            >
              <option value="">Any body style</option>
              {optionEntries(BODY_STYLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="saved-search-transmission">Transmission</label>
            <select
              id="saved-search-transmission"
              value={draft.transmission}
              onChange={updateSelect("transmission")}
            >
              <option value="">Any transmission</option>
              {optionEntries(TRANSMISSION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="saved-search-drivetrain">Drivetrain</label>
            <select
              id="saved-search-drivetrain"
              value={draft.drivetrain}
              onChange={updateSelect("drivetrain")}
            >
              <option value="">Any drivetrain</option>
              {optionEntries(DRIVETRAIN_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="saved-search-fuel-type">Fuel type</label>
            <select
              id="saved-search-fuel-type"
              value={draft.fuelType}
              onChange={updateSelect("fuelType")}
            >
              <option value="">Any fuel type</option>
              {optionEntries(FUEL_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="saved-search-city">City</label>
            <input
              id="saved-search-city"
              type="text"
              maxLength={100}
              value={draft.city}
              onChange={updateText("city")}
            />
          </div>
          <div className="field">
            <label htmlFor="saved-search-state">State</label>
            <select id="saved-search-state" value={draft.state} onChange={updateSelect("state")}>
              <option value="">Any state</option>
              {US_STATE_CODES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="saved-search-postal-code">ZIP code</label>
            <input
              id="saved-search-postal-code"
              type="text"
              inputMode="numeric"
              maxLength={10}
              value={draft.postalCode}
              onChange={updateText("postalCode")}
            />
          </div>
          <div className="field">
            <label htmlFor="saved-search-radius">Search radius (miles)</label>
            <input
              id="saved-search-radius"
              type="number"
              min={1}
              max={500}
              step={1}
              value={draft.radiusMiles}
              onChange={updateText("radiusMiles")}
            />
          </div>
        </div>
        <div className="form-actions">
          <button type="submit" className="primary-button" disabled={submitting}>
            {submitting ? "Saving search…" : "Create saved search"}
          </button>
        </div>
      </form>

      <section className="saved-search-list-section" aria-label="Existing saved searches">
        <h3>Existing saved searches</h3>
        {savedSearches.length === 0 ? (
          <div className="empty-state">
            <p>No saved searches yet. Create one above to watch for matching listings.</p>
          </div>
        ) : (
          <ul className="saved-search-list">
            {savedSearches.map((search) => (
              <li key={search.id} className="saved-search-item">
                <div className="saved-search-item-details">
                  <strong>{search.name}</strong>
                  <p className="saved-search-criteria">{describeCriteria(search.criteria)}</p>
                  <div className="dashboard-meta">
                    <span>Created {formatDate(search.createdAt)}</span>
                    {Array.isArray(search.criteria.providerIds) &&
                    search.criteria.providerIds.length > 0 ? (
                      <span>
                        Sources:{" "}
                        {(search.criteria.providerIds as unknown[])
                          .filter((value): value is string => typeof value === "string")
                          .map(formatProviderName)
                          .join(", ")}
                      </span>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  className="danger-button"
                  disabled={deletingIds.has(search.id)}
                  onClick={() => {
                    void handleDelete(search.id);
                  }}
                >
                  {deletingIds.has(search.id) ? "Deleting…" : "Delete"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
