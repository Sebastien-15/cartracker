import { readFileSync } from "node:fs";
import type { SearchLocation } from "@cartracker/domain";

/** Mean Earth radius in statute miles used for Haversine distance calculations. */
export const EARTH_RADIUS_MILES = 3958.7613;

export const US_ZIP_CENTROID_ATTRIBUTION =
  "ZIP centroids derived from the GeoNames Postal Code dataset (CC BY 4.0, https://www.geonames.org/).";

export type SearchLocationSource = "postal_code" | "city_state" | "city" | "state";

export interface ResolvedSearchLocation {
  latitude: number;
  longitude: number;
  source: SearchLocationSource;
  city: string | null;
  state: string | null;
  postalCode: string | null;
}

export const SEARCH_INPUT_ERROR_CODES = [
  "location_not_found",
  "location_ambiguous",
  "location_required",
] as const;

export type SearchInputErrorCode = (typeof SEARCH_INPUT_ERROR_CODES)[number];

/** Invalid semantic search input (for example an unknown ZIP or missing location for distance sort). */
export class SearchInputError extends Error {
  readonly code: SearchInputErrorCode;

  constructor(code: SearchInputErrorCode, message: string) {
    super(message);
    this.name = "SearchInputError";
    this.code = code;
  }
}

export interface ZipCentroidRow {
  postalCode: string;
  placeName: string;
  stateCode: string;
  latitude: number;
  longitude: number;
}

interface ZipCentroidDataset {
  byPostalCode: ReadonlyMap<string, ZipCentroidRow>;
  byCityState: ReadonlyMap<string, readonly ZipCentroidRow[]>;
  byCity: ReadonlyMap<string, readonly ZipCentroidRow[]>;
  byState: ReadonlyMap<string, readonly ZipCentroidRow[]>;
}

let cachedDataset: ZipCentroidDataset | null = null;

function normalizeCityKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function cityStateKey(cityKey: string, stateCode: string): string {
  return `${stateCode.toUpperCase()}|${cityKey}`;
}

function appendToIndex(
  index: Map<string, ZipCentroidRow[]>,
  key: string,
  row: ZipCentroidRow,
): void {
  const existing = index.get(key);
  if (existing === undefined) {
    index.set(key, [row]);
  } else {
    existing.push(row);
  }
}

function loadDataset(): ZipCentroidDataset {
  if (cachedDataset !== null) return cachedDataset;

  const fileUrl = new URL("../data/us-zip-centroids.tsv", import.meta.url);
  const raw = readFileSync(fileUrl, "utf8");
  const lines = raw.split("\n");

  const byPostalCode = new Map<string, ZipCentroidRow>();
  const cityState = new Map<string, ZipCentroidRow[]>();
  const city = new Map<string, ZipCentroidRow[]>();
  const state = new Map<string, ZipCentroidRow[]>();

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === undefined || line.length === 0) continue;
    if (i === 0 && line.startsWith("postal_code\t")) continue;
    const fields = line.split("\t");
    if (fields.length !== 5) {
      throw new Error(`Malformed US ZIP-centroid dataset row at line ${i + 1}`);
    }
    const [postalCode, placeName, stateCode, latitudeText, longitudeText] = fields;
    if (
      postalCode === undefined ||
      placeName === undefined ||
      stateCode === undefined ||
      latitudeText === undefined ||
      longitudeText === undefined
    ) {
      throw new Error(`Malformed US ZIP-centroid dataset row at line ${i + 1}`);
    }
    const latitude = Number(latitudeText);
    const longitude = Number(longitudeText);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      throw new Error(`Invalid coordinates in US ZIP-centroid dataset at line ${i + 1}`);
    }
    const row: ZipCentroidRow = {
      postalCode,
      placeName,
      stateCode: stateCode.toUpperCase(),
      latitude,
      longitude,
    };
    byPostalCode.set(row.postalCode, row);
    const cityKey = normalizeCityKey(row.placeName);
    appendToIndex(cityState, cityStateKey(cityKey, row.stateCode), row);
    appendToIndex(city, cityKey, row);
    appendToIndex(state, row.stateCode, row);
  }

  cachedDataset = {
    byPostalCode,
    byCityState: cityState,
    byCity: city,
    byState: state,
  };
  return cachedDataset;
}

/** Look up a single ZIP-code centroid (5-digit or ZIP+4 input). */
export function findZipCentroid(postalCode: string): ZipCentroidRow | null {
  const zip5 = postalCode.trim().slice(0, 5);
  if (!/^\d{5}$/.test(zip5)) return null;
  return loadDataset().byPostalCode.get(zip5) ?? null;
}

/** Total number of bundled ZIP-centroid rows (useful for diagnostics/tests). */
export function zipCentroidCount(): number {
  return loadDataset().byPostalCode.size;
}

function averageCoordinate(rows: readonly ZipCentroidRow[]): {
  latitude: number;
  longitude: number;
} {
  let latitudeSum = 0;
  let longitudeSum = 0;
  for (const row of rows) {
    latitudeSum += row.latitude;
    longitudeSum += row.longitude;
  }
  return {
    latitude: latitudeSum / rows.length,
    longitude: longitudeSum / rows.length,
  };
}

/**
 * Resolve a validated US search location to a single point using the bundled
 * ZIP-centroid dataset. ZIP takes precedence, then city+state, then city (if
 * unambiguous across states), then state centroid.
 */
export function resolveSearchLocation(location: SearchLocation): ResolvedSearchLocation {
  const dataset = loadDataset();

  if (location.postalCode !== undefined) {
    const zip5 = location.postalCode.slice(0, 5);
    const row = dataset.byPostalCode.get(zip5);
    if (row === undefined) {
      throw new SearchInputError(
        "location_not_found",
        `No US ZIP-centroid match for postal code ${zip5}`,
      );
    }
    return {
      latitude: row.latitude,
      longitude: row.longitude,
      source: "postal_code",
      city: row.placeName,
      state: row.stateCode,
      postalCode: row.postalCode,
    };
  }

  if (location.city !== undefined) {
    const cityKey = normalizeCityKey(location.city);
    if (location.state !== undefined) {
      const rows = dataset.byCityState.get(cityStateKey(cityKey, location.state)) ?? [];
      if (rows.length === 0) {
        throw new SearchInputError(
          "location_not_found",
          `No US ZIP-centroid match for city/state ${location.city}, ${location.state}`,
        );
      }
      const point = averageCoordinate(rows);
      return {
        ...point,
        source: "city_state",
        city: rows[0]?.placeName ?? location.city,
        state: location.state,
        postalCode: null,
      };
    }
    const rows = dataset.byCity.get(cityKey) ?? [];
    if (rows.length === 0) {
      throw new SearchInputError(
        "location_not_found",
        `No US ZIP-centroid match for city ${location.city}`,
      );
    }
    const states = new Set(rows.map((row) => row.stateCode));
    if (states.size > 1) {
      throw new SearchInputError(
        "location_ambiguous",
        `City ${location.city} exists in multiple states; include state or ZIP`,
      );
    }
    const point = averageCoordinate(rows);
    return {
      ...point,
      source: "city",
      city: rows[0]?.placeName ?? location.city,
      state: rows[0]?.stateCode ?? null,
      postalCode: null,
    };
  }

  if (location.state !== undefined) {
    const rows = dataset.byState.get(location.state) ?? [];
    if (rows.length === 0) {
      throw new SearchInputError(
        "location_not_found",
        `No US ZIP-centroid match for state ${location.state}`,
      );
    }
    const point = averageCoordinate(rows);
    return {
      ...point,
      source: "state",
      city: null,
      state: location.state,
      postalCode: null,
    };
  }

  throw new SearchInputError(
    "location_not_found",
    "Search location did not include a resolvable field",
  );
}

/** Great-circle distance between two WGS84 points in statute miles. */
export function haversineMiles(
  latitudeA: number,
  longitudeA: number,
  latitudeB: number,
  longitudeB: number,
): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const lat1 = toRadians(latitudeA);
  const lat2 = toRadians(latitudeB);
  const deltaLat = toRadians(latitudeB - latitudeA);
  const deltaLon = toRadians(longitudeB - longitudeA);
  const sinLat = Math.sin(deltaLat / 2);
  const sinLon = Math.sin(deltaLon / 2);
  const a = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  const clamped = Math.min(1, Math.max(0, a));
  const c = 2 * Math.atan2(Math.sqrt(clamped), Math.sqrt(1 - clamped));
  return EARTH_RADIUS_MILES * c;
}
