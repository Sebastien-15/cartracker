import {
  DEFAULT_SEARCH_LIMIT,
  DEFAULT_SEARCH_RADIUS_MILES,
  DEFAULT_SEARCH_SORT,
  searchQuerySchema,
  type SearchQuery,
  type SearchSort,
} from "@cartracker/domain";
import {
  formatMileage,
  formatPrice,
  formatProviderName,
  NOT_SPECIFIED,
  CONDITION_LABELS,
  TRANSMISSION_LABELS,
  DRIVETRAIN_LABELS,
  FUEL_TYPE_LABELS,
  BODY_STYLE_LABELS,
} from "./format.ts";

/** Raw form values. Numeric inputs stay as strings until the query is submitted. */
export interface SearchFormState {
  make: string;
  model: string;
  minYear: string;
  maxYear: string;
  /** Dollars in the form; converted to integer cents for the API. */
  minPrice: string;
  /** Dollars in the form; converted to integer cents for the API. */
  maxPrice: string;
  maxMileage: string;
  condition: string;
  transmission: string;
  drivetrain: string;
  fuelType: string;
  bodyStyle: string;
  exteriorColor: string;
  interiorColor: string;
  city: string;
  state: string;
  postalCode: string;
  radiusMiles: string;
  providerIds: string[];
}

export function createDefaultFormState(): SearchFormState {
  return {
    make: "",
    model: "",
    minYear: "",
    maxYear: "",
    minPrice: "",
    maxPrice: "",
    maxMileage: "",
    condition: "",
    transmission: "",
    drivetrain: "",
    fuelType: "",
    bodyStyle: "",
    exteriorColor: "",
    interiorColor: "",
    city: "",
    state: "",
    postalCode: "",
    radiusMiles: String(DEFAULT_SEARCH_RADIUS_MILES),
    providerIds: [],
  };
}

export function createDefaultQuery(): SearchQuery {
  return searchQuerySchema.parse({
    sort: DEFAULT_SEARCH_SORT,
    page: 1,
    limit: DEFAULT_SEARCH_LIMIT,
    radiusMiles: DEFAULT_SEARCH_RADIUS_MILES,
  });
}

type ParsedNumber = { ok: true; value: number } | { ok: false; error: string };

function parseWholeNumber(raw: string, label: string): ParsedNumber | null {
  const value = raw.trim();
  if (value === "") return null;
  if (!/^\d+$/.test(value)) return { ok: false, error: `${label} must be a whole number.` };
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) return { ok: false, error: `${label} is too large.` };
  return { ok: true, value: parsed };
}

/** Converts a dollar string (up to two decimals) to integer USD cents without floats. */
export function dollarsToCents(raw: string): number | null {
  const value = raw.trim();
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) return null;
  const wholePart = match[1] ?? "";
  const fractionPart = (match[2] ?? "").padEnd(2, "0");
  const whole = Number(wholePart);
  if (!Number.isSafeInteger(whole)) return null;
  const cents = whole * 100 + Number(fractionPart);
  return Number.isSafeInteger(cents) ? cents : null;
}

function parseDollarAmount(raw: string, label: string): ParsedNumber | null {
  const value = raw.trim();
  if (value === "") return null;
  const cents = dollarsToCents(value);
  if (cents === null) {
    return { ok: false, error: `${label} must be a dollar amount with up to two decimals.` };
  }
  return { ok: true, value: cents };
}

const FIELD_LABELS: Record<string, string> = {
  make: "Make",
  model: "Model",
  minYear: "Min year",
  maxYear: "Max year",
  minPrice: "Min price",
  maxPrice: "Max price",
  maxMileage: "Max mileage",
  condition: "Condition",
  transmission: "Transmission",
  drivetrain: "Drivetrain",
  fuelType: "Fuel type",
  bodyStyle: "Body style",
  exteriorColor: "Exterior color",
  interiorColor: "Interior color",
  city: "City",
  state: "State",
  postalCode: "ZIP code",
  radiusMiles: "Radius",
  providerIds: "Sources",
  location: "Location",
  "location.city": "City",
  "location.state": "State",
  "location.postalCode": "ZIP code",
};

export interface BuildQueryResult {
  query: SearchQuery | null;
  errors: string[];
}

export interface QueryDefaults {
  sort: SearchSort;
  page: number;
  limit: number;
}

/**
 * Validates the form values with the shared domain schema and builds the API query.
 * Empty text inputs are omitted; prices are converted from dollars to cents.
 */
export function buildSearchQuery(
  draft: SearchFormState,
  defaults: QueryDefaults,
): BuildQueryResult {
  const candidate: Record<string, unknown> = {
    sort: defaults.sort,
    page: defaults.page,
    limit: defaults.limit,
  };
  const errors: string[] = [];

  const addText = (key: keyof SearchFormState, value: string): void => {
    const trimmed = value.trim();
    if (trimmed !== "") candidate[key] = trimmed;
  };

  addText("make", draft.make);
  addText("model", draft.model);
  addText("exteriorColor", draft.exteriorColor);
  addText("interiorColor", draft.interiorColor);

  const numericFields: Array<[keyof SearchFormState, string]> = [
    ["minYear", "Min year"],
    ["maxYear", "Max year"],
    ["maxMileage", "Max mileage"],
  ];
  for (const [key, label] of numericFields) {
    const parsed = parseWholeNumber(String(draft[key]), label);
    if (parsed === null) continue;
    if (!parsed.ok) errors.push(parsed.error);
    else candidate[key] = parsed.value;
  }

  const priceFields: Array<[keyof SearchFormState, string]> = [
    ["minPrice", "Min price"],
    ["maxPrice", "Max price"],
  ];
  for (const [key, label] of priceFields) {
    const parsed = parseDollarAmount(String(draft[key]), label);
    if (parsed === null) continue;
    if (!parsed.ok) errors.push(parsed.error);
    else candidate[key] = parsed.value;
  }

  const enumFields: Array<[keyof SearchFormState, string]> = [
    ["condition", "Condition"],
    ["transmission", "Transmission"],
    ["drivetrain", "Drivetrain"],
    ["fuelType", "Fuel type"],
    ["bodyStyle", "Body style"],
  ];
  for (const [key, label] of enumFields) {
    const value = String(draft[key]).trim();
    if (value === "") continue;
    if (value === "unknown") {
      candidate[key] = value;
      continue;
    }
    const allowed = enumValuesFor(key);
    if (!allowed.includes(value)) {
      errors.push(`${label} is not a supported option.`);
      continue;
    }
    candidate[key] = value;
  }

  const radiusValue =
    draft.radiusMiles.trim() === ""
      ? { ok: true as const, value: DEFAULT_SEARCH_RADIUS_MILES }
      : parseWholeNumber(draft.radiusMiles, "Radius");
  if (radiusValue !== null) {
    if (radiusValue.ok) candidate.radiusMiles = radiusValue.value;
    else errors.push(radiusValue.error);
  }

  const location: Record<string, string> = {};
  const city = draft.city.trim();
  const state = draft.state.trim().toUpperCase();
  const postalCode = draft.postalCode.trim();
  if (city !== "") location.city = city;
  if (state !== "") location.state = state;
  if (postalCode !== "") location.postalCode = postalCode;
  if (Object.keys(location).length > 0) candidate.location = location;

  if (draft.providerIds.length > 0) {
    candidate.providerIds = [...new Set(draft.providerIds)];
  }

  if (errors.length > 0) {
    return { query: null, errors };
  }

  const parsed = searchQuerySchema.safeParse(candidate);
  if (!parsed.success) {
    const schemaErrors = parsed.error.issues.map((issue) => {
      const path = issue.path.join(".");
      if (issue.code === "custom" && path === "maxYear") {
        return "Min year must be less than or equal to max year.";
      }
      if (issue.code === "custom" && path === "maxPrice") {
        return "Min price must be less than or equal to max price.";
      }
      const label = FIELD_LABELS[path] ?? (path === "" ? "Search" : path);
      return `${label}: ${issue.message}`;
    });
    return { query: null, errors: schemaErrors };
  }
  return { query: parsed.data, errors: [] };
}

function enumValuesFor(key: keyof SearchFormState): string[] {
  switch (key) {
    case "condition":
      return Object.keys(CONDITION_LABELS);
    case "transmission":
      return Object.keys(TRANSMISSION_LABELS);
    case "drivetrain":
      return Object.keys(DRIVETRAIN_LABELS);
    case "fuelType":
      return Object.keys(FUEL_TYPE_LABELS);
    case "bodyStyle":
      return Object.keys(BODY_STYLE_LABELS);
    default:
      return [];
  }
}

export type FilterChipKey =
  | "make"
  | "model"
  | "minYear"
  | "maxYear"
  | "minPrice"
  | "maxPrice"
  | "maxMileage"
  | "condition"
  | "transmission"
  | "drivetrain"
  | "fuelType"
  | "bodyStyle"
  | "exteriorColor"
  | "interiorColor"
  | "city"
  | "state"
  | "postalCode"
  | "radiusMiles"
  | `providerId:${string}`;

export interface FilterChip {
  key: FilterChipKey;
  label: string;
  removeLabel: string;
}

function enumLabel(value: string, labels: Record<string, string>): string {
  return labels[value] ?? NOT_SPECIFIED;
}

export function getActiveFilterChips(query: SearchQuery): FilterChip[] {
  const chips: Array<{ key: FilterChipKey; label: string }> = [];
  const add = (key: FilterChipKey, label: string): void => {
    chips.push({ key, label });
  };

  if (query.make !== undefined) add("make", `Make: ${query.make}`);
  if (query.model !== undefined) add("model", `Model: ${query.model}`);
  if (query.minYear !== undefined) add("minYear", `Min year: ${query.minYear}`);
  if (query.maxYear !== undefined) add("maxYear", `Max year: ${query.maxYear}`);
  if (query.minPrice !== undefined) add("minPrice", `Min price: ${formatPrice(query.minPrice)}`);
  if (query.maxPrice !== undefined) add("maxPrice", `Max price: ${formatPrice(query.maxPrice)}`);
  if (query.maxMileage !== undefined) {
    add("maxMileage", `Max mileage: ${formatMileage(query.maxMileage)}`);
  }
  if (query.condition !== undefined) {
    add("condition", `Condition: ${enumLabel(query.condition, CONDITION_LABELS)}`);
  }
  if (query.transmission !== undefined) {
    add("transmission", `Transmission: ${enumLabel(query.transmission, TRANSMISSION_LABELS)}`);
  }
  if (query.drivetrain !== undefined) {
    add("drivetrain", `Drivetrain: ${enumLabel(query.drivetrain, DRIVETRAIN_LABELS)}`);
  }
  if (query.fuelType !== undefined) {
    add("fuelType", `Fuel type: ${enumLabel(query.fuelType, FUEL_TYPE_LABELS)}`);
  }
  if (query.bodyStyle !== undefined) {
    add("bodyStyle", `Body style: ${enumLabel(query.bodyStyle, BODY_STYLE_LABELS)}`);
  }
  if (query.exteriorColor !== undefined) {
    add("exteriorColor", `Exterior color: ${query.exteriorColor}`);
  }
  if (query.interiorColor !== undefined) {
    add("interiorColor", `Interior color: ${query.interiorColor}`);
  }
  if (query.location?.city !== undefined) add("city", `City: ${query.location.city}`);
  if (query.location?.state !== undefined) add("state", `State: ${query.location.state}`);
  if (query.location?.postalCode !== undefined)
    add("postalCode", `ZIP: ${query.location.postalCode}`);
  if (query.radiusMiles !== DEFAULT_SEARCH_RADIUS_MILES) {
    add("radiusMiles", `Radius: ${query.radiusMiles} mi`);
  }
  for (const providerId of query.providerIds ?? []) {
    add(`providerId:${providerId}`, `Source: ${formatProviderName(providerId)}`);
  }

  return chips.map((chip) => ({
    ...chip,
    removeLabel: `Remove filter: ${chip.label}`,
  }));
}

/** Removes one filter from an applied query. Location is dropped when its last field is cleared. */
export function clearQueryFilter(query: SearchQuery, key: FilterChipKey): SearchQuery {
  const next: SearchQuery = { ...query, page: 1 };

  if (key.startsWith("providerId:")) {
    const providerId = key.slice("providerId:".length);
    const remaining = (next.providerIds ?? []).filter((id) => id !== providerId);
    if (remaining.length > 0) next.providerIds = remaining;
    else delete next.providerIds;
    return next;
  }

  if (key === "city" || key === "state" || key === "postalCode") {
    if (next.location) {
      const location = { ...next.location };
      delete location[key];
      if (
        location.city === undefined &&
        location.state === undefined &&
        location.postalCode === undefined
      ) {
        delete next.location;
      } else {
        next.location = location;
      }
    }
    return next;
  }

  if (key === "radiusMiles") {
    next.radiusMiles = DEFAULT_SEARCH_RADIUS_MILES;
    return next;
  }

  const optionalKey = key as Exclude<
    FilterChipKey,
    "city" | "state" | "postalCode" | "radiusMiles" | `providerId:${string}`
  >;
  delete next[optionalKey];
  return next;
}

/** Mirrors `clearQueryFilter` for the form draft so the UI stays in sync. */
export function clearDraftFilter(draft: SearchFormState, key: FilterChipKey): SearchFormState {
  if (key.startsWith("providerId:")) {
    const providerId = key.slice("providerId:".length);
    return {
      ...draft,
      providerIds: draft.providerIds.filter((id) => id !== providerId),
    };
  }
  if (key === "radiusMiles") {
    return { ...draft, radiusMiles: String(DEFAULT_SEARCH_RADIUS_MILES) };
  }
  if (key === "city" || key === "state" || key === "postalCode") {
    return { ...draft, [key]: "" };
  }
  return { ...draft, [key]: "" };
}
