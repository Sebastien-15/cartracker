import { describe, expect, it } from "vitest";
import type { Repositories } from "../src/index.js";
import { ensureProvider, sqliteErrorCode, withTestDatabase } from "./helpers.js";

function createBasicListing(repos: Repositories) {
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

describe("tracked vehicles repository", () => {
  it("adds, lists, updates notes/status/listing, and removes tracked vehicles", () => {
    withTestDatabase(({ repos }) => {
      const { vehicle, listing } = createBasicListing(repos);

      const added = repos.trackedVehicles.add({
        vehicleId: vehicle.id,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      });
      expect(added).toMatchObject({
        vehicleId: vehicle.id,
        listingId: null,
        notes: null,
        status: "Interested",
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      });

      const updated = repos.trackedVehicles.update(added.id, {
        listingId: listing.id,
        notes: "Ask about service history",
        status: "Contacted seller",
        updatedAt: "2026-01-02T00:00:00.000Z",
      });
      expect(updated).toMatchObject({
        listingId: listing.id,
        notes: "Ask about service history",
        status: "Contacted seller",
        updatedAt: "2026-01-02T00:00:00.000Z",
      });

      const clearedNotes = repos.trackedVehicles.update(added.id, { notes: null });
      expect(clearedNotes?.notes).toBeNull();
      expect(repos.trackedVehicles.update(9999, { status: "Purchased" })).toBeUndefined();
      expect(repos.trackedVehicles.getById(added.id)?.status).toBe("Contacted seller");
      expect(repos.trackedVehicles.list()).toHaveLength(1);
      expect(repos.trackedVehicles.listByVehicleId(vehicle.id)).toHaveLength(1);
      expect(repos.trackedVehicles.listByVehicleId(9999)).toEqual([]);
      expect(repos.trackedVehicles.listByListingId(listing.id)).toHaveLength(1);
      expect(repos.trackedVehicles.listByListingId(9999)).toEqual([]);

      expect(repos.trackedVehicles.remove(added.id)).toBe(true);
      expect(repos.trackedVehicles.remove(added.id)).toBe(false);
      expect(repos.trackedVehicles.getById(added.id)).toBeUndefined();
    });
  });

  it("enforces tracking status values and listing foreign keys", () => {
    withTestDatabase(({ connection, repos }) => {
      const vehicle = repos.vehicles.create();
      expect(
        sqliteErrorCode(() =>
          connection.sqlite
            .prepare("insert into tracked_vehicles (vehicle_id, status) values (?, ?)")
            .run(vehicle.id, "Not a status"),
        ),
      ).toBe("SQLITE_CONSTRAINT_CHECK");
      expect(() => repos.trackedVehicles.add({ vehicleId: 9999 })).toThrow();
      expect(() => repos.trackedVehicles.add({ vehicleId: vehicle.id, listingId: 9999 })).toThrow();
    });
  });
});

describe("saved searches repository", () => {
  it("supports create, list, update, and remove with JSON criteria", () => {
    withTestDatabase(({ repos }) => {
      const created = repos.savedSearches.create({
        name: "Manual trucks",
        criteria: {
          make: "Ford",
          yearMin: 2020,
          maxMileage: 50_000,
          transmissions: ["Manual"],
          flags: { certified: false, count: 0 },
        },
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      });
      expect(created.criteria).toEqual({
        make: "Ford",
        yearMin: 2020,
        maxMileage: 50_000,
        transmissions: ["Manual"],
        flags: { certified: false, count: 0 },
      });

      const second = repos.savedSearches.create({
        name: "Sedans",
        criteria: { bodyStyle: "Sedan" },
        createdAt: "2026-01-02T00:00:00.000Z",
      });
      expect(repos.savedSearches.list().map((row) => row.id)).toEqual([created.id, second.id]);
      expect(repos.savedSearches.getById(created.id)).toEqual(created);
      expect(repos.savedSearches.getById(9999)).toBeUndefined();

      const updated = repos.savedSearches.update(created.id, {
        name: "Trucks under 50k",
        criteria: { make: "Ford", yearMin: 2021 },
        updatedAt: "2026-01-03T00:00:00.000Z",
      });
      expect(updated).toMatchObject({
        name: "Trucks under 50k",
        criteria: { make: "Ford", yearMin: 2021 },
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-03T00:00:00.000Z",
      });
      expect(repos.savedSearches.update(9999, { name: "None" })).toBeUndefined();

      expect(repos.savedSearches.remove(created.id)).toBe(true);
      expect(repos.savedSearches.remove(created.id)).toBe(false);
      expect(repos.savedSearches.list().map((row) => row.id)).toEqual([second.id]);
    });
  });
});

describe("notifications repository", () => {
  it("creates, filters, orders, marks read, and updates delivery state", () => {
    withTestDatabase(({ repos }) => {
      const { listing } = createBasicListing(repos);
      const change = repos.changeEvents.insertIfNew({
        listingId: listing.id,
        changeType: "price_decreased",
        detectedAt: "2026-01-02T00:00:00.000Z",
        idempotencyKey: "notify-change",
      });
      const savedSearch = repos.savedSearches.create({
        name: "Camrys",
        criteria: { model: "Camry" },
      });

      const first = repos.notifications.create({
        type: "price_decreased",
        payload: { oldPriceCents: 2_500_000, newPriceCents: 2_400_000 },
        listingId: listing.id,
        changeEventId: change.event.id,
        savedSearchId: savedSearch.id,
        createdAt: "2026-01-03T00:00:00.000Z",
      });
      expect(first).toMatchObject({
        type: "price_decreased",
        channel: "in_app",
        payload: { oldPriceCents: 2_500_000, newPriceCents: 2_400_000 },
        listingId: listing.id,
        changeEventId: change.event.id,
        savedSearchId: savedSearch.id,
        readAt: null,
        deliveryState: "pending",
        deliveredAt: null,
      });

      const second = repos.notifications.create({
        type: "new_match",
        channel: "email",
        payload: { count: 0, matched: false },
        savedSearchId: savedSearch.id,
        createdAt: "2026-01-04T00:00:00.000Z",
      });
      expect(second.channel).toBe("email");
      expect(repos.notifications.list().map((row) => row.id)).toEqual([second.id, first.id]);
      expect(repos.notifications.list({ unreadOnly: true })).toHaveLength(2);
      expect(repos.notifications.list({ type: "new_match" }).map((row) => row.id)).toEqual([
        second.id,
      ]);
      expect(repos.notifications.list({ deliveryState: "pending" })).toHaveLength(2);
      expect(repos.notifications.list({ limit: 1, offset: 1 }).map((row) => row.id)).toEqual([
        first.id,
      ]);

      const read = repos.notifications.markRead(first.id, "2026-01-05T00:00:00.000Z");
      expect(read?.readAt).toBe("2026-01-05T00:00:00.000Z");
      expect(repos.notifications.list({ unreadOnly: true }).map((row) => row.id)).toEqual([
        second.id,
      ]);
      expect(repos.notifications.markRead(9999)).toBeUndefined();

      const delivered = repos.notifications.updateDeliveryState(first.id, "delivered", {
        deliveredAt: "2026-01-06T00:00:00.000Z",
        updatedAt: "2026-01-06T00:00:00.000Z",
      });
      expect(delivered).toMatchObject({
        deliveryState: "delivered",
        deliveredAt: "2026-01-06T00:00:00.000Z",
        updatedAt: "2026-01-06T00:00:00.000Z",
      });
      const unchangedDeliveredAt = repos.notifications.updateDeliveryState(first.id, "failed", {
        updatedAt: "2026-01-07T00:00:00.000Z",
      });
      expect(unchangedDeliveredAt?.deliveryState).toBe("failed");
      expect(unchangedDeliveredAt?.deliveredAt).toBe("2026-01-06T00:00:00.000Z");
      expect(repos.notifications.updateDeliveryState(9999, "delivered")).toBeUndefined();

      const unreadAgain = repos.notifications.setReadAt(first.id, null, "2026-01-08T00:00:00.000Z");
      expect(unreadAgain?.readAt).toBeNull();
      expect(unreadAgain?.updatedAt).toBe("2026-01-08T00:00:00.000Z");

      expect(repos.notifications.remove(second.id)).toBe(true);
      expect(repos.notifications.remove(second.id)).toBe(false);
      expect(repos.notifications.getById(second.id)).toBeUndefined();
    });
  });

  it("creates notifications idempotently by idempotency key and tracks delivery attempts", () => {
    withTestDatabase(({ repos }) => {
      const first = repos.notifications.createIfNew({
        type: "price_decreased",
        idempotencyKey: "notification:change_event:10:in_app",
        deliveryState: "delivered",
        deliveredAt: "2026-01-03T00:00:00.000Z",
        createdAt: "2026-01-03T00:00:00.000Z",
      });
      expect(first.inserted).toBe(true);
      expect(first.notification).toMatchObject({
        idempotencyKey: "notification:change_event:10:in_app",
        deliveryAttempts: 0,
        lastDeliveryError: null,
      });

      const duplicate = repos.notifications.createIfNew({
        type: "price_decreased",
        idempotencyKey: "notification:change_event:10:in_app",
        deliveryState: "delivered",
      });
      expect(duplicate.inserted).toBe(false);
      expect(duplicate.notification.id).toBe(first.notification.id);
      expect(repos.notifications.list()).toHaveLength(1);
      expect(
        repos.notifications.getByIdempotencyKey("notification:change_event:10:in_app"),
      ).toEqual(first.notification);

      const failedAttempt = repos.notifications.updateDeliveryState(
        first.notification.id,
        "pending",
        {
          deliveryAttempts: 1,
          lastDeliveryError: "smtp timeout",
          updatedAt: "2026-01-04T00:00:00.000Z",
        },
      );
      expect(failedAttempt).toMatchObject({
        deliveryState: "pending",
        deliveryAttempts: 1,
        lastDeliveryError: "smtp timeout",
      });
      const delivered = repos.notifications.updateDeliveryState(
        first.notification.id,
        "delivered",
        {
          deliveryAttempts: 2,
          lastDeliveryError: null,
          deliveredAt: "2026-01-05T00:00:00.000Z",
        },
      );
      expect(delivered).toMatchObject({
        deliveryState: "delivered",
        deliveryAttempts: 2,
        lastDeliveryError: null,
        deliveredAt: "2026-01-05T00:00:00.000Z",
      });

      expect(() => repos.notifications.createIfNew({ type: "x", idempotencyKey: "" })).toThrow(
        RangeError,
      );
    });
  });

  it("enforces notification checks and nulls references when targets are deleted", () => {
    withTestDatabase(({ connection, repos }) => {
      const savedSearch = repos.savedSearches.create({
        name: "Temporary",
        criteria: {},
      });
      const notification = repos.notifications.create({
        type: "new_match",
        savedSearchId: savedSearch.id,
      });
      expect(
        sqliteErrorCode(() =>
          connection.sqlite
            .prepare("insert into notifications (type, channel) values (?, ?)")
            .run("test", "carrier-pigeon"),
        ),
      ).toBe("SQLITE_CONSTRAINT_CHECK");
      expect(
        sqliteErrorCode(() =>
          connection.sqlite
            .prepare("insert into notifications (type, delivery_state) values (?, ?)")
            .run("test", "bounced"),
        ),
      ).toBe("SQLITE_CONSTRAINT_CHECK");
      expect(() => repos.notifications.create({ type: "test", listingId: 9999 })).toThrow();

      expect(repos.savedSearches.remove(savedSearch.id)).toBe(true);
      expect(repos.notifications.getById(notification.id)?.savedSearchId).toBeNull();
    });
  });
});

describe("settings repository", () => {
  it("stores a single preferences row and preserves createdAt across saves", () => {
    withTestDatabase(({ repos }) => {
      expect(repos.settings.get()).toBeUndefined();

      const created = repos.settings.save(
        { theme: "dark", notifications: { email: false }, defaultRadiusMiles: 0 },
        { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
      );
      expect(created).toEqual({
        id: 1,
        preferences: { theme: "dark", notifications: { email: false }, defaultRadiusMiles: 0 },
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      });

      const updated = repos.settings.save(
        { theme: "light" },
        { createdAt: "2030-01-01T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z" },
      );
      expect(updated).toEqual({
        id: 1,
        preferences: { theme: "light" },
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
      });
      expect(repos.settings.get()).toEqual(updated);
      const count = repos.settings.get();
      expect(count?.id).toBe(1);
    });
  });
});

describe("recently viewed repository", () => {
  it("records one row per listing, bumps viewed_at, and lists most recent first", () => {
    withTestDatabase(({ repos }) => {
      const first = createBasicListing(repos);
      const secondVehicle = repos.vehicles.create({ make: "Honda", model: "Civic" });
      const second = repos.listings.upsert({
        providerId: first.provider.id,
        providerListingId: "listing-2",
        vehicleId: secondVehicle.id,
      });

      const viewed = repos.recentlyViewed.record({
        listingId: first.listing.id,
        viewedAt: "2026-01-01T00:00:00.000Z",
      });
      expect(viewed).toMatchObject({
        listingId: first.listing.id,
        viewedAt: "2026-01-01T00:00:00.000Z",
      });
      expect(repos.recentlyViewed.getByListingId(first.listing.id)).toEqual(viewed);

      repos.recentlyViewed.record({
        listingId: second.id,
        viewedAt: "2026-01-02T00:00:00.000Z",
      });
      const bumped = repos.recentlyViewed.record({
        listingId: first.listing.id,
        viewedAt: "2026-01-03T00:00:00.000Z",
      });
      expect(bumped.id).toBe(viewed.id);
      expect(bumped.viewedAt).toBe("2026-01-03T00:00:00.000Z");

      expect(repos.recentlyViewed.list().map((row) => row.listingId)).toEqual([
        first.listing.id,
        second.id,
      ]);
      expect(repos.recentlyViewed.list(1).map((row) => row.listingId)).toEqual([first.listing.id]);
      expect(repos.recentlyViewed.getByListingId(9999)).toBeUndefined();
      expect(() => repos.recentlyViewed.record({ listingId: 9999 })).toThrow();
    });
  });
});
