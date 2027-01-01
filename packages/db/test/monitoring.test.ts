import { describe, expect, it } from "vitest";
import type { Repositories } from "../src/index.js";
import { ensureProvider, ISO_UTC_PATTERN, withTestDatabase } from "./helpers.js";

function seedListing(repos: Repositories) {
  const provider = ensureProvider(repos);
  const vehicle = repos.vehicles.create({ make: "Toyota", model: "Camry", year: 2021 });
  const listing = repos.listings.upsert({
    providerId: provider.id,
    providerListingId: "listing-1",
    vehicleId: vehicle.id,
    currentPriceCents: 2_500_000,
    status: "active",
  });
  return { provider, vehicle, listing };
}

describe("price history repository", () => {
  it("appends observations in chronological order and supports idempotency keys", () => {
    withTestDatabase(({ repos }) => {
      const { listing } = seedListing(repos);

      const first = repos.priceHistory.append({
        listingId: listing.id,
        priceCents: 2_500_000,
        observedAt: "2026-01-02T00:00:00.000Z",
      });
      const second = repos.priceHistory.append({
        listingId: listing.id,
        priceCents: 2_400_000,
        observedAt: "2026-01-01T00:00:00.000Z",
      });
      const zero = repos.priceHistory.append({
        listingId: listing.id,
        priceCents: 0,
        observedAt: "2026-01-03T00:00:00.000Z",
        idempotencyKey: "price-key-1",
      });
      expect(first.observedAt).toBe("2026-01-02T00:00:00.000Z");
      expect(zero.priceCents).toBe(0);

      const duplicate = repos.priceHistory.append({
        listingId: listing.id,
        priceCents: 9_999_999,
        observedAt: "2026-01-04T00:00:00.000Z",
        idempotencyKey: "price-key-1",
      });
      expect(duplicate.id).toBe(zero.id);
      expect(duplicate.priceCents).toBe(0);
      expect(repos.priceHistory.getByIdempotencyKey("price-key-1")?.id).toBe(zero.id);

      const history = repos.priceHistory.listByListingId(listing.id);
      expect(history.map((row) => row.priceCents)).toEqual([2_400_000, 2_500_000, 0]);
      expect(history[0]?.id).toBe(second.id);
      expect(repos.priceHistory.listByListingId(9999)).toEqual([]);
    });
  });

  it("defaults observedAt to a UTC timestamp and rejects negative prices", () => {
    withTestDatabase(({ repos }) => {
      const { listing } = seedListing(repos);
      const observation = repos.priceHistory.append({
        listingId: listing.id,
        priceCents: 1_000_000,
      });
      expect(observation.observedAt).toMatch(ISO_UTC_PATTERN);
      expect(() => repos.priceHistory.append({ listingId: listing.id, priceCents: -1 })).toThrow();
      expect(() => repos.priceHistory.append({ listingId: 9999, priceCents: 1_000_000 })).toThrow();
    });
  });
});

describe("change event repository", () => {
  it("inserts idempotently by idempotency key and lists by listing", () => {
    withTestDatabase(({ repos }) => {
      const { listing } = seedListing(repos);

      const first = repos.changeEvents.insertIfNew({
        listingId: listing.id,
        changeType: "price_decreased",
        oldValue: 2_500_000,
        newValue: 2_400_000,
        detectedAt: "2026-01-02T00:00:00.000Z",
        idempotencyKey: "event-1",
      });
      expect(first.inserted).toBe(true);
      expect(first.event).toMatchObject({
        listingId: listing.id,
        changeType: "price_decreased",
        oldValue: 2_500_000,
        newValue: 2_400_000,
        detectedAt: "2026-01-02T00:00:00.000Z",
        idempotencyKey: "event-1",
      });

      const duplicate = repos.changeEvents.insertIfNew({
        listingId: listing.id,
        changeType: "price_increased",
        oldValue: 0,
        newValue: false,
        detectedAt: "2026-01-09T00:00:00.000Z",
        idempotencyKey: "event-1",
      });
      expect(duplicate.inserted).toBe(false);
      expect(duplicate.event).toEqual(first.event);
      expect(repos.changeEvents.getByIdempotencyKey("event-1")?.id).toBe(first.event.id);
      expect(repos.changeEvents.getByIdempotencyKey("missing")).toBeUndefined();

      const second = repos.changeEvents.insertIfNew({
        listingId: listing.id,
        changeType: "listing_unavailable",
        oldValue: { status: "active" },
        newValue: { status: "unavailable" },
        detectedAt: "2026-01-03T00:00:00.000Z",
        idempotencyKey: "event-2",
      });
      expect(second.inserted).toBe(true);
      expect(second.event.oldValue).toEqual({ status: "active" });
      expect(second.event.newValue).toEqual({ status: "unavailable" });
      expect(second.event.detectedAt).toMatch(ISO_UTC_PATTERN);

      const nullValues = repos.changeEvents.insertIfNew({
        listingId: listing.id,
        changeType: "note",
        idempotencyKey: "event-3",
      });
      expect(nullValues.event.oldValue).toBeNull();
      expect(nullValues.event.newValue).toBeNull();

      expect(
        repos.changeEvents.listByListingId(listing.id).map((row) => row.idempotencyKey),
      ).toEqual(["event-1", "event-2", "event-3"]);
      expect(repos.changeEvents.listByListingId(9999)).toEqual([]);
    });
  });

  it("requires a non-empty idempotency key and enforces foreign keys", () => {
    withTestDatabase(({ repos }) => {
      const { listing } = seedListing(repos);
      expect(() =>
        repos.changeEvents.insertIfNew({
          listingId: listing.id,
          changeType: "price_decreased",
          idempotencyKey: "",
        }),
      ).toThrow(RangeError);
      expect(() =>
        repos.changeEvents.insertIfNew({
          listingId: 9999,
          changeType: "price_decreased",
          idempotencyKey: "missing-listing",
        }),
      ).toThrow();
    });
  });
});

describe("foreign key delete behavior", () => {
  it("restricts deleting providers or vehicles referenced by listings", () => {
    withTestDatabase(({ connection, repos }) => {
      const { provider, vehicle } = seedListing(repos);

      expect(() =>
        connection.sqlite.prepare("delete from providers where id = ?").run(provider.id),
      ).toThrow();
      expect(() =>
        connection.sqlite.prepare("delete from vehicles where id = ?").run(vehicle.id),
      ).toThrow();
      expect(repos.providers.getById(provider.id)).toBeDefined();
      expect(repos.vehicles.getById(vehicle.id)).toBeDefined();
    });
  });

  it("cascades listing history/events and sets nullable references on listing delete", () => {
    withTestDatabase(({ repos }) => {
      const { listing } = seedListing(repos);
      const tracked = repos.trackedVehicles.add({
        vehicleId: listing.vehicleId,
        listingId: listing.id,
        notes: "Watch this one",
      });
      const savedSearch = repos.savedSearches.create({
        name: "Camrys",
        criteria: { make: "Toyota" },
      });

      repos.priceHistory.append({ listingId: listing.id, priceCents: 2_500_000 });
      const change = repos.changeEvents.insertIfNew({
        listingId: listing.id,
        changeType: "price_decreased",
        idempotencyKey: "cascade-event",
      });
      const notification = repos.notifications.create({
        type: "listing_unavailable",
        listingId: listing.id,
        changeEventId: change.event.id,
        savedSearchId: savedSearch.id,
      });

      expect(repos.listings.remove(listing.id)).toBe(true);
      expect(repos.priceHistory.listByListingId(listing.id)).toEqual([]);
      expect(repos.changeEvents.listByListingId(listing.id)).toEqual([]);
      expect(repos.trackedVehicles.getById(tracked.id)?.listingId).toBeNull();
      const remainingNotification = repos.notifications.getById(notification.id);
      expect(remainingNotification?.listingId).toBeNull();
      expect(remainingNotification?.changeEventId).toBeNull();
      expect(remainingNotification?.savedSearchId).toBe(savedSearch.id);
    });
  });

  it("cascades tracked vehicles when their vehicle is deleted", () => {
    withTestDatabase(({ repos }) => {
      const vehicle = repos.vehicles.create({ make: "Honda" });
      const tracked = repos.trackedVehicles.add({ vehicleId: vehicle.id });
      expect(repos.vehicles.remove(vehicle.id)).toBe(true);
      expect(repos.trackedVehicles.getById(tracked.id)).toBeUndefined();
    });
  });
});

describe("change events recent listing", () => {
  it("lists recent events newest first with optional change-type filter", () => {
    withTestDatabase(({ repos }) => {
      const provider = ensureProvider(repos);
      const vehicle = repos.vehicles.create({ make: "Toyota", model: "Camry" });
      const listing = repos.listings.upsert({
        providerId: provider.id,
        providerListingId: "recent-events",
        vehicleId: vehicle.id,
      });
      repos.changeEvents.insertIfNew({
        listingId: listing.id,
        changeType: "price_decreased",
        oldValue: 2_000_000,
        newValue: 1_900_000,
        detectedAt: "2026-01-01T00:00:00.000Z",
        idempotencyKey: "recent-1",
      });
      repos.changeEvents.insertIfNew({
        listingId: listing.id,
        changeType: "listing_unavailable",
        newValue: { status: "unavailable" },
        detectedAt: "2026-01-02T00:00:00.000Z",
        idempotencyKey: "recent-2",
      });
      repos.changeEvents.insertIfNew({
        listingId: listing.id,
        changeType: "price_decreased",
        oldValue: 1_900_000,
        newValue: 1_800_000,
        detectedAt: "2026-01-03T00:00:00.000Z",
        idempotencyKey: "recent-3",
      });

      expect(repos.changeEvents.listRecent().map((event) => event.changeType)).toEqual([
        "price_decreased",
        "listing_unavailable",
        "price_decreased",
      ]);
      expect(
        repos.changeEvents
          .listRecent({ changeTypes: ["price_decreased"], limit: 1 })
          .map((event) => event.idempotencyKey),
      ).toEqual(["recent-3"]);
      expect(repos.changeEvents.listRecent({ changeTypes: [] })).toHaveLength(3);
      expect(repos.changeEvents.listRecent({ changeTypes: ["listing_sold"] })).toEqual([]);
    });
  });
});
