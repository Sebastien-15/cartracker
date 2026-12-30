import {
  type NormalizedListing,
  PROVIDER_ERROR_CODES,
  ProviderError,
  type ProviderAdapter,
  type ProviderId,
  type ProviderSearchOptions,
  type SearchFilters,
  type SearchQuery,
  type SearchSort,
  isProviderError,
  normalizedListingSchema,
  searchFiltersSchema,
  searchQuerySchema,
} from "@cartracker/domain";
import {
  type ResolvedSearchLocation,
  SearchInputError,
  haversineMiles,
  resolveSearchLocation,
} from "./geo.js";
import type { ProviderRegistry } from "./registry.js";

export const PROVIDER_SEARCH_OUTCOMES = ["ok", ...PROVIDER_ERROR_CODES, "error"] as const;
export type ProviderSearchOutcome = (typeof PROVIDER_SEARCH_OUTCOMES)[number];

/** Per-provider search outcome included in every coordinator response. */
export interface ProviderSearchStatus {
  providerId: ProviderId;
  outcome: ProviderSearchOutcome;
  /** Safe operator-facing summary; never contains secrets, raw payloads, or VINs. */
  message: string | null;
  durationMs: number;
  listingCount: number;
}

/** Normalized listing plus its computed distance from the resolved search location. */
export type SearchListing = NormalizedListing & {
  /** Distance in miles when both search and listing coordinates are known; otherwise null. */
  distanceMiles: number | null;
};

export interface SearchLogContext {
  providerId: ProviderId;
  outcome: ProviderSearchOutcome;
  message: string | null;
  durationMs: number;
  listingCount: number;
}

export interface SearchLogger {
  warn(message: string, context: SearchLogContext): void;
}

export interface SearchPostProcessContext {
  query: SearchQuery;
  resolvedLocation: ResolvedSearchLocation | null;
}

/**
 * Phase 4 duplicate-detection extension point: receives all filtered, distance-enriched
 * listings before sorting and pagination and returns them (optionally annotated/linked)
 * without dropping individual provider listings.
 */
export type SearchPostProcessor = (
  listings: readonly SearchListing[],
  context: SearchPostProcessContext,
) => SearchListing[];

export interface SearchCoordinatorOptions {
  registry: ProviderRegistry;
  // Provider selection comes from the registry plus optional `providerIds` filters.
  /** Per-provider timeout covering the complete provider fetch (default 5000 ms). */
  providerTimeoutMs?: number;
  /** Maximum number of providers queried concurrently (default 4). */
  maxConcurrency?: number;
  /** Page size requested from each provider adapter (default 100). */
  providerPageSize?: number;
  /** Safety cap on provider pages followed per search (default 10). */
  maxProviderPages?: number;
  logger?: SearchLogger;
  postProcess?: SearchPostProcessor;
}

export interface SearchResult {
  listings: SearchListing[];
  /** Total matches after filtering and before pagination. */
  total: number;
  page: number;
  limit: number;
  sort: SearchSort;
  providerStatuses: ProviderSearchStatus[];
  resolvedLocation: ResolvedSearchLocation | null;
}

const DEFAULT_PROVIDER_TIMEOUT_MS = 5000;
const DEFAULT_MAX_CONCURRENCY = 4;
const DEFAULT_PROVIDER_PAGE_SIZE = 100;
const DEFAULT_MAX_PROVIDER_PAGES = 10;

const VIN_LIKE_PATTERN = /\b[A-HJ-NPR-Z0-9]{17}\b/giu;

const defaultSearchLogger: SearchLogger = {
  warn(_message, context) {
    console.warn(JSON.stringify({ level: "warn", component: "search", ...context }));
  },
};

function sanitizeMessage(message: string): string {
  const cleaned = message
    .replace(VIN_LIKE_PATTERN, "[redacted]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .replace(
      /\b(api[_-]?key|token|secret|password|authorization)\s*([:=])\s*[^\s,;]+/gi,
      "$1$2[redacted]",
    )
    .replace(/\s+/g, " ")
    .trim();
  return cleaned.length > 500 ? `${cleaned.slice(0, 500)}...` : cleaned;
}

function matchesText(value: string | null, filter: string): boolean {
  return value?.toLowerCase().includes(filter.toLowerCase()) === true;
}

function matchesEnumFilter(value: string | null, filter: string): boolean {
  if (filter === "unknown") return value === null || value === "unknown";
  return value === filter;
}

/**
 * Pure filter pass over normalized listings. Missing/unknown attributes never match a
 * set numeric or text filter (they are not coerced to zero/empty strings).
 */
export function filterListings(
  listings: readonly SearchListing[],
  filters: SearchFilters,
): SearchListing[] {
  return listings.filter((listing) => {
    if (filters.providerIds !== undefined && !filters.providerIds.includes(listing.providerId)) {
      return false;
    }
    if (filters.make !== undefined && !matchesText(listing.make, filters.make)) return false;
    if (filters.model !== undefined && !matchesText(listing.model, filters.model)) return false;
    if (filters.minYear !== undefined) {
      if (listing.year === null || listing.year < filters.minYear) return false;
    }
    if (filters.maxYear !== undefined) {
      if (listing.year === null || listing.year > filters.maxYear) return false;
    }
    if (filters.minPrice !== undefined) {
      if (listing.price === null || listing.price < filters.minPrice) return false;
    }
    if (filters.maxPrice !== undefined) {
      if (listing.price === null || listing.price > filters.maxPrice) return false;
    }
    if (filters.maxMileage !== undefined) {
      if (listing.mileage === null || listing.mileage > filters.maxMileage) return false;
    }
    if (
      filters.condition !== undefined &&
      !matchesEnumFilter(listing.condition, filters.condition)
    ) {
      return false;
    }
    if (
      filters.transmission !== undefined &&
      !matchesEnumFilter(listing.transmission, filters.transmission)
    ) {
      return false;
    }
    if (
      filters.drivetrain !== undefined &&
      !matchesEnumFilter(listing.drivetrain, filters.drivetrain)
    ) {
      return false;
    }
    if (filters.fuelType !== undefined && !matchesEnumFilter(listing.fuelType, filters.fuelType)) {
      return false;
    }
    if (
      filters.bodyStyle !== undefined &&
      !matchesEnumFilter(listing.bodyStyle, filters.bodyStyle)
    ) {
      return false;
    }
    if (
      filters.exteriorColor !== undefined &&
      !matchesText(listing.exteriorColor, filters.exteriorColor)
    ) {
      return false;
    }
    if (
      filters.interiorColor !== undefined &&
      !matchesText(listing.interiorColor, filters.interiorColor)
    ) {
      return false;
    }
    if (filters.location !== undefined) {
      // Listings without resolvable coordinates are explicitly excluded from radius
      // filtered searches rather than being assigned distance 0.
      if (listing.distanceMiles === null || listing.distanceMiles > filters.radiusMiles) {
        return false;
      }
    }
    return true;
  });
}

export function enrichListingsWithDistance(
  listings: readonly NormalizedListing[],
  resolvedLocation: ResolvedSearchLocation | null,
): SearchListing[] {
  return listings.map((listing) => {
    const latitude = listing.location?.latitude ?? null;
    const longitude = listing.location?.longitude ?? null;
    const distanceMiles =
      resolvedLocation !== null && latitude !== null && longitude !== null
        ? haversineMiles(resolvedLocation.latitude, resolvedLocation.longitude, latitude, longitude)
        : null;
    return { ...listing, distanceMiles };
  });
}

function compareListingIdentity(a: NormalizedListing, b: NormalizedListing): number {
  if (a.providerId !== b.providerId) return a.providerId < b.providerId ? -1 : 1;
  if (a.providerListingId < b.providerListingId) return -1;
  if (a.providerListingId > b.providerListingId) return 1;
  return 0;
}

function compareNullableNumber(a: number | null, b: number | null, direction: 1 | -1): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (a === b) return 0;
  return a < b ? -direction : direction;
}

function compareBySort(sort: SearchSort): (a: SearchListing, b: SearchListing) => number {
  switch (sort) {
    case "price_asc":
      return (a, b) => compareNullableNumber(a.price, b.price, 1);
    case "price_desc":
      return (a, b) => compareNullableNumber(a.price, b.price, -1);
    case "mileage_asc":
      return (a, b) => compareNullableNumber(a.mileage, b.mileage, 1);
    case "mileage_desc":
      return (a, b) => compareNullableNumber(a.mileage, b.mileage, -1);
    case "year_asc":
      return (a, b) => compareNullableNumber(a.year, b.year, 1);
    case "year_desc":
      return (a, b) => compareNullableNumber(a.year, b.year, -1);
    case "date_listed_asc":
      return (a, b) =>
        compareNullableNumber(Date.parse(a.dateFirstObserved), Date.parse(b.dateFirstObserved), 1);
    case "date_listed_desc":
      return (a, b) =>
        compareNullableNumber(Date.parse(a.dateFirstObserved), Date.parse(b.dateFirstObserved), -1);
    case "distance_asc":
      return (a, b) => compareNullableNumber(a.distanceMiles, b.distanceMiles, 1);
    case "distance_desc":
      return (a, b) => compareNullableNumber(a.distanceMiles, b.distanceMiles, -1);
  }
}

/** Deterministic sort: primary metric ascending/descending, nulls last, then provider/listing ID tie-break. */
export function sortListings(
  listings: readonly SearchListing[],
  sort: SearchSort,
): SearchListing[] {
  const compareMetric = compareBySort(sort);
  return [...listings].sort((a, b) => {
    const metric = compareMetric(a, b);
    if (metric !== 0) return metric;
    return compareListingIdentity(a, b);
  });
}

export function paginateListings<T>(
  listings: readonly T[],
  pagination: { page: number; limit: number },
): T[] {
  const offset = (pagination.page - 1) * pagination.limit;
  return listings.slice(offset, offset + pagination.limit);
}

interface ValidatedProviderPage {
  listings: NormalizedListing[];
  nextCursor: string | null;
  droppedCount: number;
}

function malformedResult(providerId: ProviderId, message: string): ProviderError {
  return new ProviderError("malformed_response", message, { providerId });
}

function validateProviderPage(raw: unknown, providerId: ProviderId): ValidatedProviderPage {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw malformedResult(providerId, "Provider returned a non-object search result");
  }
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.listings)) {
    throw malformedResult(providerId, "Provider search result did not include a listings array");
  }

  const listings: NormalizedListing[] = [];
  let droppedCount = 0;
  for (const item of record.listings) {
    const parsed = normalizedListingSchema.safeParse(item);
    if (!parsed.success || parsed.data.providerId !== providerId) {
      droppedCount += 1;
      continue;
    }
    listings.push(parsed.data);
  }

  let nextCursor: string | null = null;
  if (record.nextCursor !== null && record.nextCursor !== undefined) {
    if (typeof record.nextCursor !== "string") {
      throw malformedResult(providerId, "Provider returned a non-string pagination cursor");
    }
    const trimmed = record.nextCursor.trim();
    if (trimmed.length === 0 || trimmed.length > 500) {
      throw malformedResult(providerId, "Provider returned an invalid pagination cursor");
    }
    nextCursor = trimmed;
  }

  return { listings, nextCursor, droppedCount };
}

async function fetchProviderPages(
  adapter: ProviderAdapter,
  filters: SearchFilters,
  pageSize: number,
  maxPages: number,
): Promise<{ listings: NormalizedListing[]; droppedCount: number }> {
  const collected: NormalizedListing[] = [];
  let droppedCount = 0;
  let cursor: string | null = null;
  const seenCursors = new Set<string>();

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const options: ProviderSearchOptions =
      cursor === null ? { limit: pageSize } : { limit: pageSize, cursor };
    const rawPage = await adapter.searchVehicles(filters, options);
    const page = validateProviderPage(rawPage, adapter.providerId);
    collected.push(...page.listings);
    droppedCount += page.droppedCount;
    if (page.nextCursor === null) break;
    if (seenCursors.has(page.nextCursor)) {
      throw malformedResult(adapter.providerId, "Provider returned a repeated pagination cursor");
    }
    seenCursors.add(page.nextCursor);
    cursor = page.nextCursor;
  }

  return { listings: collected, droppedCount };
}

function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  providerId: ProviderId,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(
        new ProviderError("timeout", `Provider "${providerId}" timed out after ${timeoutMs} ms`, {
          providerId,
        }),
      );
    }, timeoutMs);

    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(limit, items.length);

  async function runWorker(): Promise<void> {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      const item = items[index];
      if (item === undefined) return;
      results[index] = await worker(item);
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

function positiveIntegerOption(name: string, value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive integer`);
  }
  return value;
}

export class SearchCoordinator {
  private readonly registry: ProviderRegistry;
  private readonly providerTimeoutMs: number;
  private readonly maxConcurrency: number;
  private readonly providerPageSize: number;
  private readonly maxProviderPages: number;
  private readonly logger: SearchLogger;
  private readonly postProcess: SearchPostProcessor | undefined;

  constructor(options: SearchCoordinatorOptions) {
    this.registry = options.registry;
    this.providerTimeoutMs = positiveIntegerOption(
      "providerTimeoutMs",
      options.providerTimeoutMs,
      DEFAULT_PROVIDER_TIMEOUT_MS,
    );
    this.maxConcurrency = positiveIntegerOption(
      "maxConcurrency",
      options.maxConcurrency,
      DEFAULT_MAX_CONCURRENCY,
    );
    const pageSize = positiveIntegerOption(
      "providerPageSize",
      options.providerPageSize,
      DEFAULT_PROVIDER_PAGE_SIZE,
    );
    if (pageSize > 100) {
      throw new RangeError("providerPageSize must be between 1 and 100");
    }
    this.providerPageSize = pageSize;
    this.maxProviderPages = positiveIntegerOption(
      "maxProviderPages",
      options.maxProviderPages,
      DEFAULT_MAX_PROVIDER_PAGES,
    );
    this.logger = options.logger ?? defaultSearchLogger;
    this.postProcess = options.postProcess;
  }

  async search(queryInput: SearchQuery): Promise<SearchResult> {
    const query = searchQuerySchema.parse(queryInput);
    const filters = searchFiltersSchema.parse(query);
    const resolvedLocation =
      query.location === undefined ? null : resolveSearchLocation(query.location);

    if (resolvedLocation === null && query.sort.startsWith("distance_")) {
      throw new SearchInputError(
        "location_required",
        `Sort option "${query.sort}" requires a location filter`,
      );
    }

    const selectedProviderIds =
      filters.providerIds === undefined ? null : new Set<ProviderId>(filters.providerIds);
    const adapters = this.registry
      .listEnabled()
      .filter(
        (adapter) => selectedProviderIds === null || selectedProviderIds.has(adapter.providerId),
      );
    const providerResults = await runWithConcurrency(adapters, this.maxConcurrency, (adapter) =>
      this.queryProvider(adapter, filters),
    );

    const providerStatuses = providerResults.map((result) => result.status);
    const mergedListings = providerResults.flatMap((result) => result.listings);
    const enriched = enrichListingsWithDistance(mergedListings, resolvedLocation);
    let processed = filterListings(enriched, filters);
    if (this.postProcess !== undefined) {
      processed = this.postProcess(processed, { query, resolvedLocation });
    }
    const sorted = sortListings(processed, query.sort);
    const listings = paginateListings(sorted, { page: query.page, limit: query.limit });

    return {
      listings,
      total: sorted.length,
      page: query.page,
      limit: query.limit,
      sort: query.sort,
      providerStatuses,
      resolvedLocation,
    };
  }

  private async queryProvider(
    adapter: ProviderAdapter,
    filters: SearchFilters,
  ): Promise<{ listings: NormalizedListing[]; status: ProviderSearchStatus }> {
    const providerId = adapter.providerId;
    const startedAt = Date.now();
    try {
      const fetchPromise = fetchProviderPages(
        adapter,
        filters,
        this.providerPageSize,
        this.maxProviderPages,
      );
      const result = await withTimeout(fetchPromise, this.providerTimeoutMs, providerId);
      const durationMs = Date.now() - startedAt;
      if (result.droppedCount > 0) {
        this.logger.warn("Dropped invalid provider listings", {
          providerId,
          outcome: "malformed_response",
          message: `Dropped ${result.droppedCount} invalid listing(s)`,
          durationMs,
          listingCount: result.droppedCount,
        });
      }
      return {
        listings: result.listings,
        status: {
          providerId,
          outcome: "ok",
          message: null,
          durationMs,
          listingCount: result.listings.length,
        },
      };
    } catch (error: unknown) {
      const durationMs = Date.now() - startedAt;
      const outcome: ProviderSearchOutcome = isProviderError(error) ? error.code : "error";
      const rawMessage = isProviderError(error)
        ? error.message
        : error instanceof Error && error.message.trim().length > 0
          ? error.message
          : "Provider request failed";
      const message = sanitizeMessage(rawMessage);
      this.logger.warn("Provider search failed", {
        providerId,
        outcome,
        message,
        durationMs,
        listingCount: 0,
      });
      return {
        listings: [],
        status: {
          providerId,
          outcome,
          message,
          durationMs,
          listingCount: 0,
        },
      };
    }
  }
}

export function createSearchCoordinator(options: SearchCoordinatorOptions): SearchCoordinator {
  return new SearchCoordinator(options);
}
