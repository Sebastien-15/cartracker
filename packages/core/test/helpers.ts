import {
  type NormalizedListing,
  type ProviderAdapter,
  type ProviderListingId,
  type ProviderListingLookup,
  type ProviderSearchOptions,
  type ProviderSearchResult,
  type ProviderStatus,
  type SearchFilters,
  normalizedListingSchema,
} from "@cartracker/domain";
import type { SearchLogContext, SearchLogger } from "../src/index.js";

export function makeListing(
  providerId: string,
  providerListingId: string,
  overrides: Record<string, unknown> = {},
): NormalizedListing {
  return normalizedListingSchema.parse({
    providerId,
    providerListingId,
    year: 2020,
    make: "Toyota",
    model: "Camry",
    trim: null,
    exteriorColor: null,
    interiorColor: null,
    transmission: "automatic",
    drivetrain: "fwd",
    fuelType: "gasoline",
    engine: null,
    bodyStyle: "sedan",
    condition: "used",
    mileage: 30000,
    price: 2000000,
    previousPrice: null,
    sellerName: "Synthetic Seller",
    location: {
      city: "Austin",
      state: "TX",
      postalCode: "78701",
      latitude: 30.2711,
      longitude: -97.7437,
    },
    listingUrl: `https://example.invalid/${providerId}/${providerListingId}`,
    imageUrls: [],
    dateFirstObserved: "2026-11-01T00:00:00.000Z",
    dateLastUpdated: "2026-12-01T00:00:00.000Z",
    listingStatus: "active",
    dataSource: providerId,
    ...overrides,
  });
}

export type SearchHandler = (
  filters: SearchFilters,
  options?: ProviderSearchOptions,
) => Promise<ProviderSearchResult> | ProviderSearchResult;

export class FakeAdapter implements ProviderAdapter {
  readonly providerId: string;
  calls = 0;
  readonly filtersSeen: SearchFilters[] = [];
  readonly optionsSeen: Array<ProviderSearchOptions | undefined> = [];

  constructor(
    providerId: string,
    private readonly handler: SearchHandler = () => ({
      listings: [],
      nextCursor: null,
      total: 0,
    }),
  ) {
    this.providerId = providerId;
  }

  async searchVehicles(
    filters: SearchFilters,
    options?: ProviderSearchOptions,
  ): Promise<ProviderSearchResult> {
    this.calls += 1;
    this.filtersSeen.push(filters);
    this.optionsSeen.push(options);
    return this.handler(filters, options);
  }

  async getVehicleDetails(_providerListingId: ProviderListingId): Promise<ProviderListingLookup> {
    return { outcome: "not_found" };
  }

  async getProviderStatus(): Promise<ProviderStatus> {
    return {
      providerId: this.providerId,
      status: "ok",
      checkedAt: "2026-12-29T00:00:00.000Z",
      message: null,
    };
  }

  normalizeVehicleData(rawData: unknown): NormalizedListing {
    return normalizedListingSchema.parse(rawData);
  }
}

export function listingsAdapter(
  providerId: string,
  listings: readonly NormalizedListing[],
): FakeAdapter {
  return new FakeAdapter(providerId, () => ({
    listings: [...listings],
    nextCursor: null,
    total: listings.length,
  }));
}

export interface CapturedLog {
  message: string;
  context: SearchLogContext;
}

export function captureLogger(): {
  logs: CapturedLog[];
  logger: SearchLogger;
} {
  const logs: CapturedLog[] = [];
  return {
    logs,
    logger: {
      warn(message, context) {
        logs.push({ message, context });
      },
    },
  };
}
