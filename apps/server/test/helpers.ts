import type {
  NormalizedListing,
  ProviderAdapter,
  ProviderListingId,
  ProviderListingLookup,
  ProviderSearchOptions,
  ProviderSearchResult,
  ProviderStatus,
  SearchFilters,
} from "@cartracker/domain";
import { normalizedListingSchema } from "@cartracker/domain";

export interface LogCapture {
  entries: string[];
  stream: { write(chunk: string): void };
  serialized(): string;
}

export function captureLogStream(): LogCapture {
  const entries: string[] = [];
  return {
    entries,
    stream: {
      write(chunk: string) {
        entries.push(chunk);
      },
    },
    serialized() {
      return entries.join("");
    },
  };
}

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
    mileage: 30_000,
    price: 2_000_000,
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

export interface FakeAdapterHandlers {
  search?: (
    filters: SearchFilters,
    options?: ProviderSearchOptions,
  ) => Promise<ProviderSearchResult> | ProviderSearchResult;
  details?: (providerListingId: ProviderListingId) => Promise<ProviderListingLookup>;
  status?: () => Promise<ProviderStatus>;
}

export class FakeAdapter implements ProviderAdapter {
  readonly providerId: string;
  private readonly handlers: FakeAdapterHandlers;

  constructor(providerId: string, handlers: FakeAdapterHandlers = {}) {
    this.providerId = providerId;
    this.handlers = handlers;
  }

  async searchVehicles(
    filters: SearchFilters,
    options?: ProviderSearchOptions,
  ): Promise<ProviderSearchResult> {
    if (this.handlers.search !== undefined) return this.handlers.search(filters, options);
    return { listings: [], nextCursor: null, total: 0 };
  }

  async getVehicleDetails(providerListingId: ProviderListingId): Promise<ProviderListingLookup> {
    if (this.handlers.details !== undefined) return this.handlers.details(providerListingId);
    return { outcome: "not_found" };
  }

  async getProviderStatus(): Promise<ProviderStatus> {
    if (this.handlers.status !== undefined) return this.handlers.status();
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
