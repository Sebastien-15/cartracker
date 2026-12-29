import { describe, expect, it } from "vitest";
import type { Repositories } from "../src/index.js";
import { ensureProvider, sqliteErrorCode, withTestDatabase } from "./helpers.js";

function seedSearchCatalog(repos: Repositories): {
  toyotaListingId: number;
  hondaListingId: number;
  fordListingId: number;
} {
  const mock = ensureProvider(repos, "mock");
  const other = ensureProvider(repos, "other");
  const toyota = repos.vehicles.create({
    year: 2021,
    make: "Toyota",
    model: "Camry",
    trim: "SE",
    bodyStyle: "Sedan",
    transmission: "Automatic",
    drivetrain: "FWD",
    fuelType: "Gasoline",
    exteriorColor: "Blue",
  });
  const honda = repos.vehicles.create({
    year: 2019,
    make: "Honda",
    model: "Civic",
    bodyStyle: "Coupe",
    transmission: "Manual",
    drivetrain: "FWD",
    fuelType: "Gasoline",
    exteriorColor: "Red",
  });
  const ford = repos.vehicles.create({
    year: 2022,
    make: "Ford",
    model: "F-150",
    bodyStyle: "Truck",
    transmission: "Automatic",
    drivetrain: "4WD",
    fuelType: "Gasoline",
    exteriorColor: "White",
  });

  const toyotaListing = repos.listings.upsert({
    providerId: mock.id,
    providerListingId: "mock-1",
    vehicleId: toyota.id,
    currentPriceCents: 2_500_000,
    mileage: 30_000,
    condition: "used",
    city: "Austin",
    state: "TX",
    latitude: 30.2672,
    longitude: -97.7431,
    status: "active",
    firstObservedAt: "2026-01-01T00:00:00.000Z",
  });
  const hondaListing = repos.listings.upsert({
    providerId: other.id,
    providerListingId: "other-1",
    vehicleId: honda.id,
    currentPriceCents: 1_800_000,
    mileage: 45_000,
    condition: "used",
    city: "Los Angeles",
    state: "CA",
    latitude: 34.0522,
    longitude: -118.2437,
    status: "active",
    firstObservedAt: "2026-02-01T00:00:00.000Z",
  });
  const fordListing = repos.listings.upsert({
    providerId: mock.id,
    providerListingId: "mock-2",
    vehicleId: ford.id,
    currentPriceCents: 4_000_000,
    mileage: 10_000,
    condition: "new",
    city: "Dallas",
    state: "TX",
    latitude: 32.7767,
    longitude: -96.797,
    status: "unavailable",
    firstObservedAt: "2026-03-01T00:00:00.000Z",
  });

  return {
    toyotaListingId: toyotaListing.id,
    hondaListingId: hondaListing.id,
    fordListingId: fordListing.id,
  };
}

describe("listings repository", () => {
  it("upserts by provider and provider listing ID while preserving first observation", () => {
    withTestDatabase(({ repos }) => {
      const provider = ensureProvider(repos, "mock");
      const vehicle = repos.vehicles.create({
        year: 2021,
        make: "Toyota",
        model: "Camry",
        trim: "SE",
      });

      const created = repos.listings.upsert({
        providerId: provider.id,
        providerListingId: "ext-1",
        vehicleId: vehicle.id,
        currentPriceCents: 2_500_000,
        previousPriceCents: 2_600_000,
        mileage: 32_000,
        condition: "used",
        seller: "Example Dealer",
        city: "Austin",
        state: "TX",
        postalCode: "78701",
        latitude: 30.2672,
        longitude: -97.7431,
        listingUrl: "https://example.test/listings/ext-1",
        images: ["https://example.test/images/1.jpg"],
        attributes: { doors: 4, certified: false },
        status: "active",
        firstObservedAt: "2026-01-01T00:00:00.000Z",
        lastUpdatedAt: "2026-01-02T00:00:00.000Z",
        lastCheckedAt: "2026-01-03T00:00:00.000Z",
      });

      expect(created).toMatchObject({
        providerId: "mock",
        providerListingId: "ext-1",
        vehicleId: vehicle.id,
        currentPriceCents: 2_500_000,
        mileage: 32_000,
        images: ["https://example.test/images/1.jpg"],
        attributes: { doors: 4, certified: false },
        status: "active",
        firstObservedAt: "2026-01-01T00:00:00.000Z",
        lastUpdatedAt: "2026-01-02T00:00:00.000Z",
        lastCheckedAt: "2026-01-03T00:00:00.000Z",
      });

      const updated = repos.listings.upsert({
        providerId: "mock",
        providerListingId: "ext-1",
        vehicleId: vehicle.id,
        currentPriceCents: 2_400_000,
        firstObservedAt: "2030-01-01T00:00:00.000Z",
        lastUpdatedAt: "2026-01-10T00:00:00.000Z",
      });

      expect(updated.id).toBe(created.id);
      expect(updated.currentPriceCents).toBe(2_400_000);
      expect(updated.firstObservedAt).toBe("2026-01-01T00:00:00.000Z");
      expect(updated.lastCheckedAt).toBe("2026-01-03T00:00:00.000Z");
      expect(updated.lastUpdatedAt).toBe("2026-01-10T00:00:00.000Z");
      expect(updated.mileage).toBeNull();
      expect(updated.condition).toBeNull();
      expect(updated.status).toBeNull();

      const clearedCheck = repos.listings.upsert({
        providerId: "mock",
        providerListingId: "ext-1",
        vehicleId: vehicle.id,
        lastCheckedAt: null,
      });
      expect(clearedCheck.lastCheckedAt).toBeNull();
      expect(repos.listings.getByProviderListingId("mock", "ext-1")?.id).toBe(created.id);
      expect(repos.listings.listByVehicleId(vehicle.id)).toHaveLength(1);
    });
  });

  it("allows the same provider listing ID across different providers", () => {
    withTestDatabase(({ repos }) => {
      const mock = ensureProvider(repos, "mock");
      const other = ensureProvider(repos, "other");
      const vehicle = repos.vehicles.create({ make: "Toyota" });

      const first = repos.listings.upsert({
        providerId: mock.id,
        providerListingId: "shared-id",
        vehicleId: vehicle.id,
        currentPriceCents: 1_000_000,
      });
      const second = repos.listings.upsert({
        providerId: other.id,
        providerListingId: "shared-id",
        vehicleId: vehicle.id,
        currentPriceCents: 1_100_000,
      });

      expect(second.id).not.toBe(first.id);
      expect(repos.listings.listByVehicleId(vehicle.id)).toHaveLength(2);
    });
  });

  it("round-trips NULL separately from 0, false, and active status", () => {
    withTestDatabase(({ repos }) => {
      const provider = ensureProvider(repos);
      const vehicle = repos.vehicles.create();
      const unknown = repos.listings.upsert({
        providerId: provider.id,
        providerListingId: "unknown",
        vehicleId: vehicle.id,
      });
      expect(unknown.currentPriceCents).toBeNull();
      expect(unknown.previousPriceCents).toBeNull();
      expect(unknown.mileage).toBeNull();
      expect(unknown.status).toBeNull();
      expect(unknown.attributes).toBeNull();
      expect(unknown.images).toBeNull();
      expect(unknown.latitude).toBeNull();

      const falsy = repos.listings.upsert({
        providerId: provider.id,
        providerListingId: "falsy",
        vehicleId: vehicle.id,
        currentPriceCents: 0,
        previousPriceCents: 0,
        mileage: 0,
        latitude: 0,
        longitude: 0,
        attributes: { count: 0, flag: false, note: "" },
        images: [],
        status: "active",
      });
      expect(falsy.currentPriceCents).toBe(0);
      expect(falsy.previousPriceCents).toBe(0);
      expect(falsy.mileage).toBe(0);
      expect(falsy.latitude).toBe(0);
      expect(falsy.longitude).toBe(0);
      expect(falsy.attributes).toEqual({ count: 0, flag: false, note: "" });
      expect(falsy.images).toEqual([]);
      expect(falsy.status).toBe("active");
    });
  });

  it("returns listings with provider and vehicle attribution", () => {
    withTestDatabase(({ repos }) => {
      const { toyotaListingId } = seedSearchCatalog(repos);
      const result = repos.listings.getWithRelations(toyotaListingId);
      expect(result?.listing.id).toBe(toyotaListingId);
      expect(result?.provider.id).toBe("mock");
      expect(result?.vehicle).toMatchObject({
        make: "Toyota",
        model: "Camry",
        year: 2021,
      });
      expect(repos.listings.getWithRelations(9999)).toBeUndefined();
      expect(repos.listings.getById(9999)).toBeUndefined();
      expect(repos.listings.getByProviderListingId("mock", "missing")).toBeUndefined();
    });
  });

  it("validates IDs and enforces foreign keys", () => {
    withTestDatabase(({ repos }) => {
      const provider = ensureProvider(repos);
      const vehicle = repos.vehicles.create();

      expect(() =>
        repos.listings.upsert({
          providerId: "Bad_ID",
          providerListingId: "x",
          vehicleId: vehicle.id,
        }),
      ).toThrow(RangeError);
      expect(() =>
        repos.listings.upsert({
          providerId: provider.id,
          providerListingId: "",
          vehicleId: vehicle.id,
        }),
      ).toThrow(RangeError);

      expect(
        sqliteErrorCode(() =>
          repos.listings.upsert({
            providerId: "missing-provider",
            providerListingId: "x",
            vehicleId: vehicle.id,
          }),
        ),
      ).toBe("SQLITE_CONSTRAINT_FOREIGNKEY");
      expect(
        sqliteErrorCode(() =>
          repos.listings.upsert({
            providerId: provider.id,
            providerListingId: "x",
            vehicleId: 9999,
          }),
        ),
      ).toBe("SQLITE_CONSTRAINT_FOREIGNKEY");
    });
  });

  it("updates a partial patch and removes listings", () => {
    withTestDatabase(({ repos }) => {
      const provider = ensureProvider(repos);
      const vehicle = repos.vehicles.create();
      const listing = repos.listings.upsert({
        providerId: provider.id,
        providerListingId: "patch-me",
        vehicleId: vehicle.id,
        currentPriceCents: 2_000_000,
        mileage: 20_000,
        status: "active",
      });

      const updated = repos.listings.update(listing.id, {
        currentPriceCents: 1_950_000,
        status: "unavailable",
        lastCheckedAt: "2026-04-01T00:00:00.000Z",
      });
      expect(updated).toMatchObject({
        id: listing.id,
        currentPriceCents: 1_950_000,
        mileage: 20_000,
        status: "unavailable",
        lastCheckedAt: "2026-04-01T00:00:00.000Z",
      });
      expect(repos.listings.update(listing.id, {})?.id).toBe(listing.id);
      expect(repos.listings.update(9999, { status: "sold" })).toBeUndefined();

      expect(repos.listings.remove(listing.id)).toBe(true);
      expect(repos.listings.remove(listing.id)).toBe(false);
      expect(repos.listings.getById(listing.id)).toBeUndefined();
    });
  });

  it("filters and sorts search results across joined vehicles and providers", () => {
    withTestDatabase(({ repos }) => {
      const { toyotaListingId, hondaListingId, fordListingId } = seedSearchCatalog(repos);

      const ids = (filters: Parameters<Repositories["listings"]["search"]>[0]): number[] =>
        repos.listings.search(filters).map((row) => row.listing.id);

      expect(ids({})).toEqual([fordListingId, hondaListingId, toyotaListingId]);
      expect(ids({ make: "Toyota" })).toEqual([toyotaListingId]);
      expect(ids({ model: "Civic" })).toEqual([hondaListingId]);
      expect(ids({ yearMin: 2020 })).toEqual([fordListingId, toyotaListingId]);
      expect(ids({ minPriceCents: 1_900_000, maxPriceCents: 3_000_000 })).toEqual([
        toyotaListingId,
      ]);
      expect(ids({ maxMileage: 35_000 })).toEqual([fordListingId, toyotaListingId]);
      expect(ids({ condition: "new" })).toEqual([fordListingId]);
      expect(ids({ transmission: "Manual" })).toEqual([hondaListingId]);
      expect(ids({ drivetrain: "4WD" })).toEqual([fordListingId]);
      expect(ids({ fuelType: "Gasoline" })).toHaveLength(3);
      expect(ids({ bodyStyle: "Truck" })).toEqual([fordListingId]);
      expect(ids({ exteriorColor: "Blue" })).toEqual([toyotaListingId]);
      expect(ids({ providerId: "mock" })).toEqual([fordListingId, toyotaListingId]);
      expect(ids({ status: "active" })).toEqual([hondaListingId, toyotaListingId]);
      expect(ids({ state: "TX", city: "Austin" })).toEqual([toyotaListingId]);
      expect(
        ids({ minLatitude: 29, maxLatitude: 31, minLongitude: -99, maxLongitude: -97 }),
      ).toEqual([toyotaListingId]);

      expect(ids({ sortBy: "price", sortDirection: "asc" })).toEqual([
        hondaListingId,
        toyotaListingId,
        fordListingId,
      ]);
      expect(ids({ sortBy: "price", sortDirection: "desc" })).toEqual([
        fordListingId,
        toyotaListingId,
        hondaListingId,
      ]);
      expect(ids({ sortBy: "mileage", sortDirection: "asc" })).toEqual([
        fordListingId,
        toyotaListingId,
        hondaListingId,
      ]);
      expect(ids({ sortBy: "year", sortDirection: "desc" })).toEqual([
        fordListingId,
        toyotaListingId,
        hondaListingId,
      ]);
      expect(ids({ sortBy: "price", sortDirection: "asc", limit: 1, offset: 1 })).toEqual([
        toyotaListingId,
      ]);

      const first = repos.listings.search({ make: "Toyota" })[0];
      expect(first?.provider.displayName).toBe("mock provider");
      expect(first?.vehicle.make).toBe("Toyota");
    });
  });
});
