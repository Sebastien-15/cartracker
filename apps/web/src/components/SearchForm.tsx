import { US_STATE_CODES } from "@cartracker/domain";
import type { ChangeEvent, FormEvent } from "react";
import {
  BODY_STYLE_LABELS,
  CONDITION_LABELS,
  DRIVETRAIN_LABELS,
  FUEL_TYPE_LABELS,
  formatProviderName,
  TRANSMISSION_LABELS,
} from "../search/format.ts";
import type { SearchFormState } from "../search/filters.ts";

export interface SearchFormProps {
  draft: SearchFormState;
  providers: readonly string[];
  providersError: string | null;
  errors: readonly string[];
  onChange: (next: SearchFormState) => void;
  onSubmit: () => void;
  onReset: () => void;
}

function optionList(labels: Record<string, string>): Array<[string, string]> {
  return Object.entries(labels);
}

export function SearchForm({
  draft,
  providers,
  providersError,
  errors,
  onChange,
  onSubmit,
  onReset,
}: SearchFormProps) {
  const update = <K extends keyof SearchFormState>(key: K, value: SearchFormState[K]): void => {
    onChange({ ...draft, [key]: value });
  };

  const updateText =
    (key: keyof SearchFormState) =>
    (event: ChangeEvent<HTMLInputElement>): void => {
      update(key, event.target.value);
    };

  const updateSelect =
    (key: keyof SearchFormState) =>
    (event: ChangeEvent<HTMLSelectElement>): void => {
      update(key, event.target.value);
    };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    onSubmit();
  };

  const handleProvidersChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    const selected = Array.from(event.target.selectedOptions, (option) => option.value);
    update("providerIds", selected);
  };

  return (
    <form className="search-form" onSubmit={handleSubmit} aria-label="Search filters">
      <div className="form-heading">
        <h2>Filters</h2>
      </div>

      {errors.length > 0 && (
        <div className="form-errors" role="alert">
          <p>Check the search filters:</p>
          <ul>
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
        </div>
      )}

      <fieldset>
        <legend>Vehicle</legend>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="filter-make">Make</label>
            <input
              id="filter-make"
              type="text"
              value={draft.make}
              onChange={updateText("make")}
              placeholder="Any make"
              maxLength={100}
            />
          </div>
          <div className="field">
            <label htmlFor="filter-model">Model</label>
            <input
              id="filter-model"
              type="text"
              value={draft.model}
              onChange={updateText("model")}
              placeholder="Any model"
              maxLength={100}
            />
          </div>
          <div className="field">
            <label htmlFor="filter-min-year">Min year</label>
            <input
              id="filter-min-year"
              type="number"
              min={1900}
              max={2100}
              step={1}
              inputMode="numeric"
              value={draft.minYear}
              onChange={updateText("minYear")}
              placeholder="e.g. 2015"
            />
          </div>
          <div className="field">
            <label htmlFor="filter-max-year">Max year</label>
            <input
              id="filter-max-year"
              type="number"
              min={1900}
              max={2100}
              step={1}
              inputMode="numeric"
              value={draft.maxYear}
              onChange={updateText("maxYear")}
              placeholder="e.g. 2024"
            />
          </div>
          <div className="field">
            <label htmlFor="filter-condition">Condition</label>
            <select
              id="filter-condition"
              value={draft.condition}
              onChange={updateSelect("condition")}
            >
              <option value="">Any condition</option>
              {optionList(CONDITION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-body-style">Body style</label>
            <select
              id="filter-body-style"
              value={draft.bodyStyle}
              onChange={updateSelect("bodyStyle")}
            >
              <option value="">Any body style</option>
              {optionList(BODY_STYLE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-exterior-color">Exterior color</label>
            <input
              id="filter-exterior-color"
              type="text"
              value={draft.exteriorColor}
              onChange={updateText("exteriorColor")}
              placeholder="e.g. Silver"
              maxLength={100}
            />
          </div>
          <div className="field">
            <label htmlFor="filter-interior-color">Interior color</label>
            <input
              id="filter-interior-color"
              type="text"
              value={draft.interiorColor}
              onChange={updateText("interiorColor")}
              placeholder="e.g. Black"
              maxLength={100}
            />
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend>Price &amp; mileage</legend>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="filter-min-price">Min price (USD)</label>
            <input
              id="filter-min-price"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={draft.minPrice}
              onChange={updateText("minPrice")}
              placeholder="e.g. 15000"
              aria-describedby="price-hint"
            />
          </div>
          <div className="field">
            <label htmlFor="filter-max-price">Max price (USD)</label>
            <input
              id="filter-max-price"
              type="number"
              min={0}
              step="0.01"
              inputMode="decimal"
              value={draft.maxPrice}
              onChange={updateText("maxPrice")}
              placeholder="e.g. 35000"
              aria-describedby="price-hint"
            />
          </div>
          <div className="field field-wide">
            <label htmlFor="filter-max-mileage">Max mileage (miles)</label>
            <input
              id="filter-max-mileage"
              type="number"
              min={0}
              step={1}
              inputMode="numeric"
              value={draft.maxMileage}
              onChange={updateText("maxMileage")}
              placeholder="e.g. 50000"
            />
          </div>
        </div>
        <p id="price-hint" className="field-hint">
          Prices are entered in US dollars and sent to the API as integer cents.
        </p>
      </fieldset>

      <fieldset>
        <legend>Powertrain</legend>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="filter-transmission">Transmission</label>
            <select
              id="filter-transmission"
              value={draft.transmission}
              onChange={updateSelect("transmission")}
            >
              <option value="">Any transmission</option>
              {optionList(TRANSMISSION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-drivetrain">Drivetrain</label>
            <select
              id="filter-drivetrain"
              value={draft.drivetrain}
              onChange={updateSelect("drivetrain")}
            >
              <option value="">Any drivetrain</option>
              {optionList(DRIVETRAIN_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field field-wide">
            <label htmlFor="filter-fuel-type">Fuel type</label>
            <select
              id="filter-fuel-type"
              value={draft.fuelType}
              onChange={updateSelect("fuelType")}
            >
              <option value="">Any fuel type</option>
              {optionList(FUEL_TYPE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend>Location (US)</legend>
        <div className="form-grid">
          <div className="field field-wide">
            <label htmlFor="filter-city">City</label>
            <input
              id="filter-city"
              type="text"
              value={draft.city}
              onChange={updateText("city")}
              placeholder="e.g. Austin"
              maxLength={100}
            />
          </div>
          <div className="field">
            <label htmlFor="filter-state">State</label>
            <select id="filter-state" value={draft.state} onChange={updateSelect("state")}>
              <option value="">Any state</option>
              {US_STATE_CODES.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="filter-postal-code">ZIP code</label>
            <input
              id="filter-postal-code"
              type="text"
              inputMode="numeric"
              value={draft.postalCode}
              onChange={updateText("postalCode")}
              placeholder="12345"
              maxLength={10}
            />
          </div>
          <div className="field field-wide">
            <label htmlFor="filter-radius">Search radius (miles)</label>
            <input
              id="filter-radius"
              type="number"
              min={1}
              max={500}
              step={1}
              inputMode="numeric"
              value={draft.radiusMiles}
              onChange={updateText("radiusMiles")}
            />
          </div>
        </div>
      </fieldset>

      <fieldset>
        <legend>Source</legend>
        <div className="field">
          <label htmlFor="filter-sources">Listing sources</label>
          <select
            id="filter-sources"
            multiple
            size={Math.min(Math.max(providers.length, 2), 4)}
            value={draft.providerIds}
            onChange={handleProvidersChange}
            aria-describedby="sources-hint"
          >
            {providers.map((providerId) => (
              <option key={providerId} value={providerId}>
                {formatProviderName(providerId)}
              </option>
            ))}
          </select>
          <p id="sources-hint" className="field-hint">
            Select one or more sources, or leave empty to search all enabled sources.
          </p>
          {providersError && (
            <p className="field-warning" role="status">
              Could not load the sources list ({providersError}). Sources reported by search results
              are shown instead.
            </p>
          )}
        </div>
      </fieldset>

      <div className="form-actions">
        <button type="submit" className="primary-button">
          Search
        </button>
        <button type="button" className="secondary-button" onClick={onReset}>
          Reset all
        </button>
      </div>
    </form>
  );
}
