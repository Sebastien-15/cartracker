import {
  type NormalizedListing,
  ProviderError,
  type ProviderAdapter,
  type ProviderErrorCode,
  type ProviderListingId,
  type ProviderListingLookup,
  type ProviderSearchOptions,
  type ProviderSearchResult,
  type ProviderStatus,
  type SearchFilters,
  normalizedListingSchema,
  providerErrorCodeSchema,
  providerListingIdSchema,
  providerSearchOptionsSchema,
} from "@cartracker/domain";
import { MOCK_RAW_LISTINGS } from "./fixtures.js";

export const MOCK_PROVIDER_ID = "mock" as const;

const DEFAULT_LIMIT = 20;

const FAILURE_MESSAGES: Readonly<Record<ProviderErrorCode, string>> = {
  timeout: "Mock provider simulated a request timeout",
  rate_limited: "Mock provider simulated a rate limit",
  auth_failed: "Mock provider simulated an authentication failure",
  provider_unreachable: "Mock provider simulated an outage",
  malformed_response: "Mock provider simulated a malformed response",
  invalid_request: "Mock provider simulated an invalid request",
  unexpected_error: "Mock provider simulated an unexpected error",
};

export interface MockProviderOptions {
  /**
   * Test seam: make provider calls fail with the given typed provider error.
   * Defaults to `null` (normal operation).
   */
  failureMode?: ProviderErrorCode | null;
}

function matchesText(value: string | null, filter: string): boolean {
  return value?.toLowerCase().includes(filter.trim().toLowerCase()) === true;
}

function matchesLocation(listing: NormalizedListing, filters: SearchFilters): boolean {
  const locationFilter = filters.location;
  if (locationFilter === undefined) return true;
  const location = listing.location;
  if (location === null) return false;
  if (
    locationFilter.state !== undefined &&
    (location.state === null || location.state.toLowerCase() !== locationFilter.state.toLowerCase())
  ) {
    return false;
  }
  if (locationFilter.postalCode !== undefined) {
    if (location.postalCode === null) return false;
    if (location.postalCode.slice(0, 5) !== locationFilter.postalCode.slice(0, 5)) return false;
  }
  if (locationFilter.city !== undefined && !matchesText(location.city, locationFilter.city)) {
    return false;
  }
  return true;
}

/**
 * Matches attribute and text location filters. Radius filtering is intentionally
 * applied by the search coordinator, which owns the bundled US ZIP-centroid data;
 * this adapter accepts the full `SearchFilters` contract for symmetry.
 */
function matchesFilters(listing: NormalizedListing, filters: SearchFilters): boolean {
  if (filters.providerIds !== undefined && !filters.providerIds.includes(MOCK_PROVIDER_ID)) {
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
  if (filters.condition !== undefined && listing.condition !== filters.condition) return false;
  if (filters.transmission !== undefined && listing.transmission !== filters.transmission) {
    return false;
  }
  if (filters.drivetrain !== undefined && listing.drivetrain !== filters.drivetrain) {
    return false;
  }
  if (filters.fuelType !== undefined && listing.fuelType !== filters.fuelType) return false;
  if (filters.bodyStyle !== undefined && listing.bodyStyle !== filters.bodyStyle) return false;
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
  return matchesLocation(listing, filters);
}

function compareListingIds(a: NormalizedListing, b: NormalizedListing): number {
  if (a.providerListingId < b.providerListingId) return -1;
  if (a.providerListingId > b.providerListingId) return 1;
  return 0;
}

/** Parse a numeric offset cursor. Returns `null` for malformed cursors. */
function parseCursor(cursor: string): number | null {
  if (!/^\d+$/.test(cursor)) return null;
  const offset = Number(cursor);
  if (!Number.isSafeInteger(offset) || offset < 0) return null;
  return offset;
}

/**
 * Built-in mock provider backed by deterministic synthetic fixtures. No network calls,
 * credentials, or real vehicle data.
 */
export class MockProviderAdapter implements ProviderAdapter {
  readonly providerId = MOCK_PROVIDER_ID;

  private readonly failureMode: ProviderErrorCode | null;
  private readonly listings: readonly NormalizedListing[];

  constructor(options: MockProviderOptions = {}) {
    this.failureMode =
      options.failureMode === undefined || options.failureMode === null
        ? null
        : providerErrorCodeSchema.parse(options.failureMode);
    this.listings = MOCK_RAW_LISTINGS.map((raw) => this.normalizeVehicleData(raw));
  }

  async searchVehicles(
    filters: SearchFilters,
    options: ProviderSearchOptions = {},
  ): Promise<ProviderSearchResult> {
    this.throwIfFailureMode();

    const parsedOptions = providerSearchOptionsSchema.safeParse(options);
    if (!parsedOptions.success) {
      throw new ProviderError("invalid_request", "Mock provider received invalid search options", {
        providerId: this.providerId,
      });
    }
    const limit = parsedOptions.data.limit ?? DEFAULT_LIMIT;
    let offset = 0;
    if (parsedOptions.data.cursor !== undefined && parsedOptions.data.cursor !== null) {
      const parsed = parseCursor(parsedOptions.data.cursor);
      if (parsed === null) {
        throw new ProviderError("invalid_request", "Mock provider received a malformed cursor", {
          providerId: this.providerId,
        });
      }
      offset = parsed;
    }

    const matching = this.listings
      .filter((listing) => listing.listingStatus === "active")
      .filter((listing) => matchesFilters(listing, filters))
      .sort(compareListingIds);
    const page = matching.slice(offset, offset + limit);
    const nextOffset = offset + limit;
    return {
      listings: page,
      nextCursor: nextOffset < matching.length ? String(nextOffset) : null,
      total: matching.length,
    };
  }

  async getVehicleDetails(providerListingId: ProviderListingId): Promise<ProviderListingLookup> {
    this.throwIfFailureMode();
    const parsedId = providerListingIdSchema.safeParse(providerListingId);
    if (!parsedId.success) {
      throw new ProviderError("invalid_request", "Mock provider received an invalid listing ID", {
        providerId: this.providerId,
      });
    }
    const listing = this.listings.find(
      (candidate) => candidate.providerListingId === parsedId.data,
    );
    if (listing === undefined) return { outcome: "not_found" };
    if (listing.listingStatus === "unavailable" || listing.listingStatus === "removed") {
      return { outcome: "unavailable" };
    }
    return { outcome: "found", listing };
  }

  async getProviderStatus(): Promise<ProviderStatus> {
    const checkedAt = new Date().toISOString();
    if (this.failureMode !== null) {
      return {
        providerId: this.providerId,
        status: "error",
        checkedAt,
        message: FAILURE_MESSAGES[this.failureMode],
      };
    }
    return {
      providerId: this.providerId,
      status: "ok",
      checkedAt,
      message: null,
    };
  }

  normalizeVehicleData(rawData: unknown): NormalizedListing {
    if (rawData === null || typeof rawData !== "object" || Array.isArray(rawData)) {
      throw new ProviderError("malformed_response", "Mock listing payload must be an object", {
        providerId: this.providerId,
      });
    }
    const record = rawData as Record<string, unknown>;
    // Explicitly drop any VIN field before validation/output. Unknown fields are also
    // stripped by the domain schema, but VIN handling is called out at the boundary.
    const { vin: _vin, ...withoutVin } = record;
    const candidate: Record<string, unknown> = {
      ...withoutVin,
      providerId: this.providerId,
      dataSource: this.providerId,
    };
    if (candidate.listingStatus === null || candidate.listingStatus === undefined) {
      delete candidate.listingStatus;
    }
    const parsed = normalizedListingSchema.safeParse(candidate);
    if (!parsed.success) {
      throw new ProviderError("malformed_response", "Mock listing payload failed validation", {
        providerId: this.providerId,
      });
    }
    return parsed.data;
  }

  private throwIfFailureMode(): void {
    if (this.failureMode === null) return;
    throw new ProviderError(this.failureMode, FAILURE_MESSAGES[this.failureMode], {
      providerId: this.providerId,
    });
  }
}

export function createMockProviderAdapter(options: MockProviderOptions = {}): MockProviderAdapter {
  return new MockProviderAdapter(options);
}
