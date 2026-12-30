import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createRepositories,
  type DatabaseConnection,
  openDatabase,
  type ProviderRow,
  type Repositories,
} from "@cartracker/db";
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
import type { WorkerLogger } from "../src/logger.js";

export function makeListing(
  providerId: string,
  providerListingId: string,
  overrides: Record<string, unknown> = {},
): NormalizedListing {
  return normalizedListingSchema.parse({
    providerId,
    providerListingId,
    year: 2022,
    make: "Toyota",
    model: "Camry",
    trim: "SE",
    exteriorColor: "Silver",
    interiorColor: "Black",
    transmission: "automatic",
    drivetrain: "fwd",
    fuelType: "gasoline",
    engine: "2.5L I4",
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

export function ensureProvider(
  repos: Repositories,
  id = "mock",
  displayName = `Test provider ${id}`,
): ProviderRow {
  return repos.providers.getById(id) ?? repos.providers.upsert({ id, displayName });
}

export interface SeedTrackedOptions {
  listingOverrides?: {
    currentPriceCents?: number | null;
    previousPriceCents?: number | null;
    mileage?: number | null;
    condition?: string | null;
    seller?: string | null;
    city?: string | null;
    state?: string | null;
    postalCode?: string | null;
    latitude?: number | null;
    longitude?: number | null;
    listingUrl?: string | null;
    images?: string[] | null;
    status?: "active" | "unavailable" | "sold" | "removed" | null;
    lastCheckedAt?: string | null;
    lastCheckOutcome?: string | null;
  };
}

export function seedTrackedListing(
  repos: Repositories,
  listing: NormalizedListing,
  options: SeedTrackedOptions = {},
): { trackedId: number; listingId: number; vehicleId: number } {
  ensureProvider(repos, listing.providerId);
  const vehicle = repos.vehicles.create({
    year: listing.year,
    make: listing.make,
    model: listing.model,
    trim: listing.trim,
    bodyStyle: listing.bodyStyle,
    transmission: listing.transmission,
    drivetrain: listing.drivetrain,
    fuelType: listing.fuelType,
    engine: listing.engine,
    exteriorColor: listing.exteriorColor,
    interiorColor: listing.interiorColor,
  });
  const row = repos.listings.upsert({
    providerId: listing.providerId,
    providerListingId: listing.providerListingId,
    vehicleId: vehicle.id,
    currentPriceCents: listing.price,
    previousPriceCents: listing.previousPrice,
    mileage: listing.mileage,
    condition: listing.condition,
    seller: listing.sellerName,
    city: listing.location?.city ?? null,
    state: listing.location?.state ?? null,
    postalCode: listing.location?.postalCode ?? null,
    latitude: listing.location?.latitude ?? null,
    longitude: listing.location?.longitude ?? null,
    listingUrl: listing.listingUrl,
    images: [...listing.imageUrls],
    status:
      listing.listingStatus === "unknown"
        ? null
        : listing.listingStatus === "pending"
          ? "active"
          : listing.listingStatus,
    ...options.listingOverrides,
  });
  const tracked = repos.trackedVehicles.add({
    vehicleId: vehicle.id,
    listingId: row.id,
    status: "Interested",
  });
  return { trackedId: tracked.id, listingId: row.id, vehicleId: vehicle.id };
}

export async function withMemoryDatabase<T>(
  run: (context: { repos: Repositories }) => Promise<T> | T,
): Promise<T> {
  const connection = openDatabase(":memory:");
  try {
    return await run({ repos: createRepositories(connection.db) });
  } finally {
    connection.close();
  }
}

export async function withTempDatabase<T>(
  run: (context: {
    connection: DatabaseConnection;
    repos: Repositories;
    filename: string;
  }) => Promise<T> | T,
): Promise<T> {
  const directory = mkdtempSync(join(tmpdir(), "cartracker-worker-"));
  const filename = join(directory, "cartracker.db");
  const connection = openDatabase(filename);
  try {
    return await run({ connection, repos: createRepositories(connection.db), filename });
  } finally {
    connection.close();
    rmSync(directory, { recursive: true, force: true });
  }
}

export type DetailHandler = (
  providerListingId: ProviderListingId,
) => Promise<ProviderListingLookup> | ProviderListingLookup;

export class FakeDetailAdapter implements ProviderAdapter {
  readonly providerId: string;
  readonly detailCalls: string[] = [];
  searchCalls = 0;

  constructor(
    providerId: string,
    private readonly handler: DetailHandler,
  ) {
    this.providerId = providerId;
  }

  async searchVehicles(
    _filters: SearchFilters,
    _options?: ProviderSearchOptions,
  ): Promise<ProviderSearchResult> {
    this.searchCalls += 1;
    return { listings: [], nextCursor: null, total: 0 };
  }

  async getVehicleDetails(providerListingId: ProviderListingId): Promise<ProviderListingLookup> {
    this.detailCalls.push(providerListingId);
    return this.handler(providerListingId);
  }

  async getProviderStatus(): Promise<ProviderStatus> {
    return {
      providerId: this.providerId,
      status: "ok",
      checkedAt: "2026-12-30T00:00:00.000Z",
      message: null,
    };
  }

  normalizeVehicleData(rawData: unknown): NormalizedListing {
    return normalizedListingSchema.parse(rawData);
  }
}

export interface CapturedWorkerLog {
  level: "info" | "warn";
  message: string;
  context: Record<string, unknown> | undefined;
}

export function captureWorkerLogger(): {
  logs: CapturedWorkerLog[];
  logger: WorkerLogger;
} {
  const logs: CapturedWorkerLog[] = [];
  return {
    logs,
    logger: {
      info(message, context) {
        logs.push({ level: "info", message, context });
      },
      warn(message, context) {
        logs.push({ level: "warn", message, context });
      },
    },
  };
}

export interface FakeClock {
  now: () => Date;
  sleep: (ms: number) => Promise<void>;
  sleeps: number[];
  advance: (ms: number) => void;
  currentMs: () => number;
}

export function createFakeClock(startIso = "2026-12-30T00:00:00.000Z"): FakeClock {
  let current = Date.parse(startIso);
  const sleeps: number[] = [];
  return {
    now: () => new Date(current),
    sleep: async (ms: number) => {
      sleeps.push(ms);
      current += ms;
    },
    sleeps,
    advance: (ms: number) => {
      current += ms;
    },
    currentMs: () => current,
  };
}
