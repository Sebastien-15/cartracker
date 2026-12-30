import { and, asc, desc, eq, getTableColumns, gte, lte, type SQL } from "drizzle-orm";
import {
  type CarTrackerDatabase,
  listings,
  type ListingRow,
  providers,
  type ProviderRow,
  vehicles,
  type VehicleRow,
} from "../schema.js";
import {
  assertValidProviderId,
  type ListingAttributes,
  type ListingImages,
  type ListingStatus,
  type ProviderId,
} from "../types.js";
import { nowIso } from "./helpers.js";

export interface UpsertListingInput {
  providerId: ProviderId;
  providerListingId: string;
  vehicleId: number;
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
  images?: ListingImages | null;
  attributes?: ListingAttributes | null;
  status?: ListingStatus | null;
  /** Used only on insert; the original observation time is preserved on conflict. */
  firstObservedAt?: string;
  lastUpdatedAt?: string;
  /** Preserved on conflict unless explicitly supplied (pass `null` to clear). */
  lastCheckedAt?: string | null;
  /** Outcome of the last monitoring check; preserved unless supplied. */
  lastCheckOutcome?: string | null;
}

export interface UpdateListingInput {
  vehicleId?: number;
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
  images?: ListingImages | null;
  attributes?: ListingAttributes | null;
  status?: ListingStatus | null;
  lastUpdatedAt?: string;
  lastCheckedAt?: string | null;
  lastCheckOutcome?: string | null;
}

export type ListingSortField = "price" | "mileage" | "year" | "firstObservedAt";
export type SortDirection = "asc" | "desc";

export interface ListingSearchFilters {
  make?: string;
  model?: string;
  yearMin?: number;
  yearMax?: number;
  minPriceCents?: number;
  maxPriceCents?: number;
  maxMileage?: number;
  condition?: string;
  transmission?: string;
  drivetrain?: string;
  fuelType?: string;
  bodyStyle?: string;
  exteriorColor?: string;
  interiorColor?: string;
  state?: string;
  city?: string;
  postalCode?: string;
  providerId?: ProviderId;
  status?: ListingStatus;
  minLatitude?: number;
  maxLatitude?: number;
  minLongitude?: number;
  maxLongitude?: number;
  limit?: number;
  offset?: number;
  sortBy?: ListingSortField;
  sortDirection?: SortDirection;
}

export interface ListingWithRelations {
  listing: ListingRow;
  vehicle: VehicleRow;
  provider: ProviderRow;
}

export interface ListingRepository {
  upsert(input: UpsertListingInput): ListingRow;
  getById(id: number): ListingRow | undefined;
  getByProviderListingId(providerId: ProviderId, providerListingId: string): ListingRow | undefined;
  getWithRelations(id: number): ListingWithRelations | undefined;
  listByVehicleId(vehicleId: number): ListingRow[];
  search(filters?: ListingSearchFilters): ListingWithRelations[];
  update(id: number, input: UpdateListingInput): ListingRow | undefined;
  remove(id: number): boolean;
}

function buildSearchConditions(filters: ListingSearchFilters): SQL[] {
  const conditions: SQL[] = [];
  if (filters.make !== undefined) conditions.push(eq(vehicles.make, filters.make));
  if (filters.model !== undefined) conditions.push(eq(vehicles.model, filters.model));
  if (filters.yearMin !== undefined) conditions.push(gte(vehicles.year, filters.yearMin));
  if (filters.yearMax !== undefined) conditions.push(lte(vehicles.year, filters.yearMax));
  if (filters.minPriceCents !== undefined) {
    conditions.push(gte(listings.currentPriceCents, filters.minPriceCents));
  }
  if (filters.maxPriceCents !== undefined) {
    conditions.push(lte(listings.currentPriceCents, filters.maxPriceCents));
  }
  if (filters.maxMileage !== undefined) {
    conditions.push(lte(listings.mileage, filters.maxMileage));
  }
  if (filters.condition !== undefined) {
    conditions.push(eq(listings.condition, filters.condition));
  }
  if (filters.transmission !== undefined) {
    conditions.push(eq(vehicles.transmission, filters.transmission));
  }
  if (filters.drivetrain !== undefined) {
    conditions.push(eq(vehicles.drivetrain, filters.drivetrain));
  }
  if (filters.fuelType !== undefined) {
    conditions.push(eq(vehicles.fuelType, filters.fuelType));
  }
  if (filters.bodyStyle !== undefined) {
    conditions.push(eq(vehicles.bodyStyle, filters.bodyStyle));
  }
  if (filters.exteriorColor !== undefined) {
    conditions.push(eq(vehicles.exteriorColor, filters.exteriorColor));
  }
  if (filters.interiorColor !== undefined) {
    conditions.push(eq(vehicles.interiorColor, filters.interiorColor));
  }
  if (filters.state !== undefined) conditions.push(eq(listings.state, filters.state));
  if (filters.city !== undefined) conditions.push(eq(listings.city, filters.city));
  if (filters.postalCode !== undefined) {
    conditions.push(eq(listings.postalCode, filters.postalCode));
  }
  if (filters.providerId !== undefined) {
    conditions.push(eq(listings.providerId, filters.providerId));
  }
  if (filters.status !== undefined) conditions.push(eq(listings.status, filters.status));
  if (filters.minLatitude !== undefined) {
    conditions.push(gte(listings.latitude, filters.minLatitude));
  }
  if (filters.maxLatitude !== undefined) {
    conditions.push(lte(listings.latitude, filters.maxLatitude));
  }
  if (filters.minLongitude !== undefined) {
    conditions.push(gte(listings.longitude, filters.minLongitude));
  }
  if (filters.maxLongitude !== undefined) {
    conditions.push(lte(listings.longitude, filters.maxLongitude));
  }
  return conditions;
}

export function createListingRepository(db: CarTrackerDatabase): ListingRepository {
  return {
    upsert(input) {
      assertValidProviderId(input.providerId);
      if (input.providerListingId.length === 0) {
        throw new RangeError("providerListingId must not be empty");
      }
      const now = nowIso();
      const snapshot = {
        vehicleId: input.vehicleId,
        currentPriceCents: input.currentPriceCents ?? null,
        previousPriceCents: input.previousPriceCents ?? null,
        mileage: input.mileage ?? null,
        condition: input.condition ?? null,
        seller: input.seller ?? null,
        city: input.city ?? null,
        state: input.state ?? null,
        postalCode: input.postalCode ?? null,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        listingUrl: input.listingUrl ?? null,
        images: input.images ?? null,
        attributes: input.attributes ?? null,
        status: input.status ?? null,
        lastUpdatedAt: input.lastUpdatedAt ?? now,
      };
      const conflictSet: Partial<typeof listings.$inferInsert> = { ...snapshot };
      if (input.lastCheckedAt !== undefined) {
        conflictSet.lastCheckedAt = input.lastCheckedAt;
      }
      if (input.lastCheckOutcome !== undefined) {
        conflictSet.lastCheckOutcome = input.lastCheckOutcome;
      }
      const row = db
        .insert(listings)
        .values({
          providerId: input.providerId,
          providerListingId: input.providerListingId,
          ...snapshot,
          firstObservedAt: input.firstObservedAt ?? now,
          lastCheckedAt: input.lastCheckedAt ?? null,
          lastCheckOutcome: input.lastCheckOutcome ?? null,
        })
        .onConflictDoUpdate({
          target: [listings.providerId, listings.providerListingId],
          set: conflictSet,
        })
        .returning()
        .get();
      if (!row) {
        throw new Error(`Failed to upsert listing ${input.providerId}/${input.providerListingId}`);
      }
      return row;
    },

    getById(id) {
      return db.select().from(listings).where(eq(listings.id, id)).get();
    },

    getByProviderListingId(providerId, providerListingId) {
      return db
        .select()
        .from(listings)
        .where(
          and(
            eq(listings.providerId, providerId),
            eq(listings.providerListingId, providerListingId),
          ),
        )
        .get();
    },

    getWithRelations(id) {
      return db
        .select({
          listing: getTableColumns(listings),
          vehicle: getTableColumns(vehicles),
          provider: getTableColumns(providers),
        })
        .from(listings)
        .innerJoin(vehicles, eq(listings.vehicleId, vehicles.id))
        .innerJoin(providers, eq(listings.providerId, providers.id))
        .where(eq(listings.id, id))
        .get();
    },

    listByVehicleId(vehicleId) {
      return db
        .select()
        .from(listings)
        .where(eq(listings.vehicleId, vehicleId))
        .orderBy(asc(listings.id))
        .all();
    },

    search(filters = {}) {
      const conditions = buildSearchConditions(filters);
      const sortField = filters.sortBy ?? "firstObservedAt";
      const sortDirection = filters.sortDirection === "asc" ? asc : desc;
      const sortColumn = {
        price: listings.currentPriceCents,
        mileage: listings.mileage,
        year: vehicles.year,
        firstObservedAt: listings.firstObservedAt,
      }[sortField];

      let query = db
        .select({
          listing: getTableColumns(listings),
          vehicle: getTableColumns(vehicles),
          provider: getTableColumns(providers),
        })
        .from(listings)
        .innerJoin(vehicles, eq(listings.vehicleId, vehicles.id))
        .innerJoin(providers, eq(listings.providerId, providers.id))
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(sortDirection(sortColumn), asc(listings.id))
        .$dynamic();

      if (filters.limit !== undefined) {
        query = query.limit(filters.limit);
      }
      if (filters.offset !== undefined) {
        query = query.limit(filters.limit ?? -1).offset(filters.offset);
      }
      return query.all();
    },

    update(id, input) {
      const changes: Partial<typeof listings.$inferInsert> = {};
      if (input.vehicleId !== undefined) changes.vehicleId = input.vehicleId;
      if (input.currentPriceCents !== undefined) {
        changes.currentPriceCents = input.currentPriceCents;
      }
      if (input.previousPriceCents !== undefined) {
        changes.previousPriceCents = input.previousPriceCents;
      }
      if (input.mileage !== undefined) changes.mileage = input.mileage;
      if (input.condition !== undefined) changes.condition = input.condition;
      if (input.seller !== undefined) changes.seller = input.seller;
      if (input.city !== undefined) changes.city = input.city;
      if (input.state !== undefined) changes.state = input.state;
      if (input.postalCode !== undefined) changes.postalCode = input.postalCode;
      if (input.latitude !== undefined) changes.latitude = input.latitude;
      if (input.longitude !== undefined) changes.longitude = input.longitude;
      if (input.listingUrl !== undefined) changes.listingUrl = input.listingUrl;
      if (input.images !== undefined) changes.images = input.images;
      if (input.attributes !== undefined) changes.attributes = input.attributes;
      if (input.status !== undefined) changes.status = input.status;
      if (input.lastUpdatedAt !== undefined) changes.lastUpdatedAt = input.lastUpdatedAt;
      if (input.lastCheckedAt !== undefined) changes.lastCheckedAt = input.lastCheckedAt;
      if (input.lastCheckOutcome !== undefined) changes.lastCheckOutcome = input.lastCheckOutcome;

      if (Object.keys(changes).length === 0) {
        return db.select().from(listings).where(eq(listings.id, id)).get();
      }

      return db.update(listings).set(changes).where(eq(listings.id, id)).returning().get();
    },

    remove(id) {
      const row = db
        .delete(listings)
        .where(eq(listings.id, id))
        .returning({ id: listings.id })
        .get();
      return row !== undefined;
    },
  };
}
