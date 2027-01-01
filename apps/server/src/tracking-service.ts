import { buildComparisonRows } from "@cartracker/core";
import {
  createRepositories,
  type ListingRow,
  type ProviderRow,
  type RecentlyViewedListingRow,
  type Repositories,
  type TrackedVehicleRow,
  type VehicleRow,
} from "@cartracker/db";
import {
  AVAILABILITY_CHANGE_EVENT_TYPES,
  type CompareTrackedResponse,
  type DashboardResponse,
  type NormalizedListing,
  type RecordRecentlyViewedResponse,
  type RecentlyViewedItem,
  type RecentlyViewedResponse,
  type TrackingStatus,
  type TrackedHistoryResponse,
  type TrackedListing,
  type TrackedListResponse,
  type TrackedVehicle,
  type TrackedVehicleSpec,
  availabilityChangeEventTypeSchema,
  compareTrackedResponseSchema,
  dashboardResponseSchema,
  lastCheckOutcomeSchema,
  recentlyViewedResponseSchema,
  recordRecentlyViewedResponseSchema,
  storedListingStatusSchema,
  trackedHistoryResponseSchema,
  trackedListingSchema,
  trackedListResponseSchema,
  trackedVehicleSchema,
  trackedVehicleSpecSchema,
  trackingStatusSchema,
} from "@cartracker/domain";

const DASHBOARD_SECTION_LIMIT = 5;
const RECENTLY_VIEWED_DEFAULT_LIMIT = 20;

export interface CreateTrackedInput {
  notes?: string | null;
  status?: TrackingStatus;
}

export interface UpdateTrackedInput {
  notes?: string | null;
  status?: TrackingStatus;
}

export interface TrackingServiceOptions {
  repos: Repositories;
  now?: () => Date;
}

function providerDisplayName(providerId: string): string {
  const words = providerId.split(/[-_]+/).filter((word) => word.length > 0);
  if (words.length === 0) return providerId;
  return words.map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`).join(" ");
}

function ensureProvider(repos: Repositories, providerId: string): ProviderRow {
  const existing = repos.providers.getById(providerId);
  if (existing !== undefined) return existing;
  return repos.providers.upsert({
    id: providerId,
    displayName: providerDisplayName(providerId),
  });
}

function mapIncomingListingStatus(
  incoming: NormalizedListing["listingStatus"],
  current: ListingRow["status"],
): ListingRow["status"] {
  switch (incoming) {
    case "active":
    case "pending":
      return "active";
    case "unavailable":
      return "unavailable";
    case "sold":
      return "sold";
    case "removed":
      return "removed";
    case "unknown":
      return current ?? null;
  }
}

function vehicleFieldsFromListing(listing: NormalizedListing) {
  return {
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
  };
}

function toTrackedVehicleSpec(row: VehicleRow): TrackedVehicleSpec {
  return trackedVehicleSpecSchema.parse({
    id: row.id,
    year: row.year,
    make: row.make,
    model: row.model,
    trim: row.trim,
    bodyStyle: row.bodyStyle,
    transmission: row.transmission,
    drivetrain: row.drivetrain,
    fuelType: row.fuelType,
    engine: row.engine,
    exteriorColor: row.exteriorColor,
    interiorColor: row.interiorColor,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

function toTrackedListing(row: ListingRow): TrackedListing {
  return trackedListingSchema.parse({
    id: row.id,
    providerId: row.providerId,
    providerListingId: row.providerListingId,
    currentPriceCents: row.currentPriceCents,
    previousPriceCents: row.previousPriceCents,
    mileage: row.mileage,
    condition: row.condition,
    seller: row.seller,
    city: row.city,
    state: row.state,
    postalCode: row.postalCode,
    listingUrl: row.listingUrl,
    imageUrls: row.images ?? [],
    status: row.status,
    firstObservedAt: row.firstObservedAt,
    lastUpdatedAt: row.lastUpdatedAt,
    lastCheckedAt: row.lastCheckedAt,
    lastCheckOutcome: lastCheckOutcomeSchema.parse(row.lastCheckOutcome),
  });
}

function centsFromEventValue(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

export interface TrackingService {
  listTracked(): TrackedListResponse;
  getTracked(id: number): TrackedVehicle | undefined;
  createFromListing(
    listing: NormalizedListing,
    input?: CreateTrackedInput,
  ): { created: boolean; tracked: TrackedVehicle };
  updateTracked(id: number, input: UpdateTrackedInput): TrackedVehicle | undefined;
  removeTracked(id: number): boolean;
  getHistory(id: number): TrackedHistoryResponse | undefined;
  compare(ids: readonly number[]): CompareTrackedResponse | { missingIds: number[] };
  recordRecentlyViewed(listing: NormalizedListing): RecordRecentlyViewedResponse;
  listRecentlyViewed(limit?: number): RecentlyViewedResponse;
  getDashboard(): DashboardResponse;
  /**
   * Persist a normalized listing snapshot for a saved-search match only when it is not
   * already stored. Existing listings are never overwritten outside monitoring refresh.
   */
  ensureListing(listing: NormalizedListing): { listingId: number; vehicleId: number };
}

export function createTrackingService(options: TrackingServiceOptions): TrackingService {
  const { repos } = options;
  const now = options.now ?? (() => new Date());
  const nowIso = (): string => now().toISOString();

  function persistListingSnapshot(listing: NormalizedListing): {
    listing: ListingRow;
    vehicle: VehicleRow;
  } {
    ensureProvider(repos, listing.providerId);
    const existing = repos.listings.getByProviderListingId(
      listing.providerId,
      listing.providerListingId,
    );
    const timestamp = nowIso();
    const spec = vehicleFieldsFromListing(listing);
    let vehicle: VehicleRow;
    if (existing !== undefined) {
      const updated = repos.vehicles.update(existing.vehicleId, {
        ...spec,
        updatedAt: timestamp,
      });
      if (updated === undefined) {
        throw new Error(`Vehicle ${existing.vehicleId} for listing ${existing.id} is missing`);
      }
      vehicle = updated;
    } else {
      vehicle = repos.vehicles.create({
        ...spec,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
    }

    const listingRow = repos.listings.upsert({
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
      attributes: existing?.attributes ?? null,
      status: mapIncomingListingStatus(listing.listingStatus, existing?.status ?? null),
      lastUpdatedAt: timestamp,
    });

    if (
      listingRow.currentPriceCents !== null &&
      repos.priceHistory.listByListingId(listingRow.id).length === 0
    ) {
      repos.priceHistory.append({
        listingId: listingRow.id,
        priceCents: listingRow.currentPriceCents,
        observedAt: timestamp,
        idempotencyKey: `listing:${listingRow.id}:initial:${listingRow.currentPriceCents}`,
      });
    }

    return { listing: listingRow, vehicle };
  }

  function toTrackedVehicle(row: TrackedVehicleRow): TrackedVehicle | undefined {
    const vehicle = repos.vehicles.getById(row.vehicleId);
    if (vehicle === undefined) return undefined;
    const listing = row.listingId === null ? null : (repos.listings.getById(row.listingId) ?? null);
    return trackedVehicleSchema.parse({
      id: row.id,
      vehicleId: row.vehicleId,
      listingId: row.listingId,
      notes: row.notes,
      status: trackingStatusSchema.parse(row.status),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      vehicle: toTrackedVehicleSpec(vehicle),
      listing: listing === null ? null : toTrackedListing(listing),
    });
  }

  function requireTrackedVehicle(row: TrackedVehicleRow): TrackedVehicle {
    const item = toTrackedVehicle(row);
    if (item === undefined) {
      throw new Error(`Tracked vehicle ${row.id} references a missing vehicle`);
    }
    return item;
  }

  function toRecentlyViewedItem(row: RecentlyViewedListingRow): RecentlyViewedItem | undefined {
    const listing = repos.listings.getById(row.listingId);
    if (listing === undefined) return undefined;
    const vehicle = repos.vehicles.getById(listing.vehicleId);
    if (vehicle === undefined) return undefined;
    return {
      id: row.id,
      viewedAt: row.viewedAt,
      listing: toTrackedListing(listing),
      vehicle: toTrackedVehicleSpec(vehicle),
    };
  }

  return {
    listTracked() {
      const items = repos.trackedVehicles
        .list()
        .map((row) => toTrackedVehicle(row))
        .filter((item): item is TrackedVehicle => item !== undefined);
      return trackedListResponseSchema.parse({ tracked: items });
    },

    getTracked(id) {
      const row = repos.trackedVehicles.getById(id);
      return row === undefined ? undefined : toTrackedVehicle(row);
    },

    createFromListing(listing, input = {}) {
      const snapshot = persistListingSnapshot(listing);
      const existingTracked = repos.trackedVehicles.listByListingId(snapshot.listing.id).at(0);
      if (existingTracked !== undefined) {
        return { created: false, tracked: requireTrackedVehicle(existingTracked) };
      }
      const added = repos.trackedVehicles.add({
        vehicleId: snapshot.vehicle.id,
        listingId: snapshot.listing.id,
        notes: input.notes ?? null,
        ...(input.status !== undefined ? { status: input.status } : {}),
      });
      return { created: true, tracked: requireTrackedVehicle(added) };
    },

    updateTracked(id, input) {
      const existing = repos.trackedVehicles.getById(id);
      if (existing === undefined) return undefined;
      const updated = repos.trackedVehicles.update(id, {
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      });
      return updated === undefined ? undefined : toTrackedVehicle(updated);
    },

    removeTracked(id) {
      return repos.trackedVehicles.remove(id);
    },

    getHistory(id) {
      const row = repos.trackedVehicles.getById(id);
      if (row === undefined) return undefined;
      const tracked = requireTrackedVehicle(row);
      const priceHistory =
        row.listingId === null
          ? []
          : repos.priceHistory.listByListingId(row.listingId).map((entry) => ({
              id: entry.id,
              priceCents: entry.priceCents,
              observedAt: entry.observedAt,
            }));
      const changeEvents =
        row.listingId === null
          ? []
          : repos.changeEvents.listByListingId(row.listingId).map((event) => ({
              id: event.id,
              changeType: event.changeType,
              oldValue: event.oldValue,
              newValue: event.newValue,
              detectedAt: event.detectedAt,
            }));
      return trackedHistoryResponseSchema.parse({ tracked, priceHistory, changeEvents });
    },

    compare(ids) {
      const missingIds: number[] = [];
      const items: TrackedVehicle[] = [];
      for (const id of ids) {
        const row = repos.trackedVehicles.getById(id);
        const item = row === undefined ? undefined : toTrackedVehicle(row);
        if (item === undefined) missingIds.push(id);
        else items.push(item);
      }
      if (missingIds.length > 0) return { missingIds };
      return compareTrackedResponseSchema.parse({
        items,
        rows: buildComparisonRows(items),
      });
    },

    recordRecentlyViewed(listing) {
      const snapshot = persistListingSnapshot(listing);
      const viewedRow = repos.recentlyViewed.record({
        listingId: snapshot.listing.id,
        viewedAt: nowIso(),
      });
      const item = toRecentlyViewedItem(viewedRow);
      if (item === undefined) {
        throw new Error(`Recently viewed listing ${viewedRow.listingId} is missing`);
      }
      return recordRecentlyViewedResponseSchema.parse({ viewed: item });
    },

    listRecentlyViewed(limit = RECENTLY_VIEWED_DEFAULT_LIMIT) {
      const items = repos.recentlyViewed
        .list(limit)
        .map((row) => toRecentlyViewedItem(row))
        .filter((item): item is RecentlyViewedItem => item !== undefined);
      return recentlyViewedResponseSchema.parse({ items });
    },

    ensureListing(listing) {
      const existing = repos.listings.getByProviderListingId(
        listing.providerId,
        listing.providerListingId,
      );
      if (existing !== undefined) {
        return { listingId: existing.id, vehicleId: existing.vehicleId };
      }
      const snapshot = persistListingSnapshot(listing);
      return { listingId: snapshot.listing.id, vehicleId: snapshot.vehicle.id };
    },

    getDashboard() {
      const trackedCount = repos.trackedVehicles.list().length;
      const recentlyViewed = repos.recentlyViewed
        .list(DASHBOARD_SECTION_LIMIT)
        .map((row) => toRecentlyViewedItem(row))
        .filter((item): item is RecentlyViewedItem => item !== undefined);

      const recentlyAddedListings = repos.listings
        .search({
          limit: DASHBOARD_SECTION_LIMIT,
          sortBy: "firstObservedAt",
          sortDirection: "desc",
        })
        .map((entry) => ({
          listing: toTrackedListing(entry.listing),
          vehicle: toTrackedVehicleSpec(entry.vehicle),
        }));

      const priceReductions = repos.changeEvents
        .listRecent({ changeTypes: ["price_decreased"], limit: DASHBOARD_SECTION_LIMIT })
        .map((event) => {
          const listing = repos.listings.getById(event.listingId);
          const vehicle =
            listing === undefined ? undefined : repos.vehicles.getById(listing.vehicleId);
          return {
            id: event.id,
            listingId: event.listingId,
            detectedAt: event.detectedAt,
            oldValueCents: centsFromEventValue(event.oldValue),
            newValueCents: centsFromEventValue(event.newValue),
            listing: listing === undefined ? null : toTrackedListing(listing),
            vehicle: vehicle === undefined ? null : toTrackedVehicleSpec(vehicle),
          };
        });

      const availabilityChanges = repos.changeEvents
        .listRecent({
          changeTypes: [...AVAILABILITY_CHANGE_EVENT_TYPES],
          limit: DASHBOARD_SECTION_LIMIT,
        })
        .flatMap((event) => {
          const parsedType = availabilityChangeEventTypeSchema.safeParse(event.changeType);
          if (!parsedType.success) return [];
          const listing = repos.listings.getById(event.listingId);
          const vehicle =
            listing === undefined ? undefined : repos.vehicles.getById(listing.vehicleId);
          return [
            {
              id: event.id,
              listingId: event.listingId,
              changeType: parsedType.data,
              detectedAt: event.detectedAt,
              listing: listing === undefined ? null : toTrackedListing(listing),
              vehicle: vehicle === undefined ? null : toTrackedVehicleSpec(vehicle),
            },
          ];
        });

      const savedSearches = repos.savedSearches
        .list()
        .slice(0, DASHBOARD_SECTION_LIMIT)
        .map((row) => ({
          id: row.id,
          name: row.name,
          criteria: row.criteria,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        }));

      const recentNotifications = repos.notifications
        .list({ limit: DASHBOARD_SECTION_LIMIT })
        .map((row) => ({
          id: row.id,
          type: row.type,
          channel: row.channel,
          payload: row.payload ?? null,
          listingId: row.listingId,
          changeEventId: row.changeEventId,
          savedSearchId: row.savedSearchId,
          readAt: row.readAt,
          deliveryState: row.deliveryState,
          deliveredAt: row.deliveredAt,
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        }));

      return dashboardResponseSchema.parse({
        summary: { trackedCount },
        recentlyViewed,
        recentlyAddedListings,
        priceReductions,
        availabilityChanges,
        savedSearches,
        recentNotifications,
      });
    },
  };
}

/** Helper used by tests or future scripts that only have a database connection. */
export function createTrackingServiceFromDatabase(db: Parameters<typeof createRepositories>[0]) {
  return createTrackingService({ repos: createRepositories(db) });
}

export { storedListingStatusSchema };
