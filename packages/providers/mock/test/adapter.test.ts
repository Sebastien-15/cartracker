import { describe, expect, it } from "vitest";
import {
  PROVIDER_ERROR_CODES,
  ProviderError,
  isProviderError,
  searchFiltersSchema,
} from "@cartracker/domain";
import {
  MOCK_PROVIDER_ID,
  MOCK_RAW_LISTINGS,
  MockProviderAdapter,
  createMockProviderAdapter,
} from "../src/index.js";

const adapter = new MockProviderAdapter();
const filters = (input: Record<string, unknown> = {}) => searchFiltersSchema.parse(input);

describe("mock provider fixtures", () => {
  it("normalizes every synthetic fixture against the domain schema", () => {
    expect(MOCK_RAW_LISTINGS.length).toBeGreaterThanOrEqual(20);
    const normalized = MOCK_RAW_LISTINGS.map((raw) => adapter.normalizeVehicleData(raw));
    expect(new Set(normalized.map((listing) => listing.providerListingId)).size).toBe(
      normalized.length,
    );
    for (const listing of normalized) {
      expect(listing.providerId).toBe(MOCK_PROVIDER_ID);
      expect(listing.dataSource).toBe(MOCK_PROVIDER_ID);
    }
  });

  it("covers varied attributes, missing fields, and an explicitly unavailable listing", () => {
    const normalized = MOCK_RAW_LISTINGS.map((raw) => adapter.normalizeVehicleData(raw));
    expect(new Set(normalized.map((listing) => listing.make)).size).toBeGreaterThanOrEqual(15);
    expect(new Set(normalized.map((listing) => listing.bodyStyle)).size).toBeGreaterThanOrEqual(7);
    expect(new Set(normalized.map((listing) => listing.fuelType)).size).toBeGreaterThanOrEqual(3);
    expect(normalized.some((listing) => listing.trim === null)).toBe(true);
    expect(normalized.some((listing) => listing.price === null)).toBe(true);
    expect(normalized.some((listing) => listing.mileage === null)).toBe(true);
    expect(normalized.some((listing) => listing.location === null)).toBe(true);
    expect(
      normalized.some(
        (listing) =>
          listing.location !== null &&
          listing.location.latitude === null &&
          listing.location.longitude === null,
      ),
    ).toBe(true);
    expect(normalized.filter((listing) => listing.listingStatus === "unavailable")).toHaveLength(1);
  });

  it("contains no VIN field or VIN-like values", () => {
    const normalized = MOCK_RAW_LISTINGS.map((raw) => adapter.normalizeVehicleData(raw));
    const serialized = JSON.stringify({ raw: MOCK_RAW_LISTINGS, normalized });
    expect(serialized).not.toMatch(/"vin"\s*:/i);
    expect(serialized).not.toMatch(/\b[A-HJ-NPR-Z0-9]{17}\b/);
    for (const listing of normalized) {
      expect(Object.keys(listing)).not.toContain("vin");
    }
  });
});

describe("mock provider search", () => {
  it("returns normalized active listings sorted deterministically", async () => {
    const result = await adapter.searchVehicles(filters(), { limit: 100 });
    expect(result.total).toBe(25);
    expect(result.listings).toHaveLength(25);
    expect(result.nextCursor).toBeNull();
    expect(result.listings.every((listing) => listing.listingStatus === "active")).toBe(true);
    const ids = result.listings.map((listing) => listing.providerListingId);
    expect(ids).toEqual([...ids].sort());
    expect(ids).not.toContain("mock-024");
  });

  it("filters by make and model using case-insensitive partial matches", async () => {
    const toyota = await adapter.searchVehicles(filters({ make: "TOY" }));
    expect(toyota.listings.map((listing) => listing.providerListingId)).toEqual([
      "mock-001",
      "mock-019",
    ]);
    const civic = await adapter.searchVehicles(filters({ model: "civ" }));
    expect(civic.listings.map((listing) => listing.providerListingId)).toEqual(["mock-002"]);
  });

  it("filters numeric ranges inclusively and excludes unknown values", async () => {
    const cheap = await adapter.searchVehicles(filters({ minPrice: 2000000, maxPrice: 2500000 }));
    expect(cheap.listings.map((listing) => listing.providerListingId)).toEqual([
      "mock-001",
      "mock-002",
      "mock-005",
      "mock-023",
    ]);
    const lowMileage = await adapter.searchVehicles(filters({ maxMileage: 10000 }));
    expect(lowMileage.listings.every((listing) => listing.mileage !== null)).toBe(true);
    expect(
      lowMileage.listings.every((listing) => listing.mileage !== null && listing.mileage <= 10000),
    ).toBe(true);
    expect(lowMileage.listings.map((listing) => listing.providerListingId)).not.toContain(
      "mock-025",
    );
    const yearRange = await adapter.searchVehicles(filters({ minYear: 2024, maxYear: 2024 }));
    expect(yearRange.listings.map((listing) => listing.providerListingId)).toEqual([
      "mock-004",
      "mock-013",
      "mock-021",
    ]);
  });

  it("filters enum and color attributes", async () => {
    const electric = await adapter.searchVehicles(filters({ fuelType: "electric" }));
    expect(electric.listings.map((listing) => listing.providerListingId)).toEqual([
      "mock-004",
      "mock-008",
      "mock-013",
      "mock-025",
    ]);
    const trucks = await adapter.searchVehicles(filters({ bodyStyle: "truck" }));
    expect(trucks.listings.map((listing) => listing.providerListingId)).toEqual([
      "mock-003",
      "mock-026",
    ]);
    const certified = await adapter.searchVehicles(filters({ condition: "certified_used" }));
    expect(certified.listings.length).toBeGreaterThan(0);
    expect(certified.listings.every((listing) => listing.condition === "certified_used")).toBe(
      true,
    );
    const grayTrim = await adapter.searchVehicles(filters({ exteriorColor: "gray" }));
    expect(grayTrim.listings.length).toBeGreaterThan(0);
    expect(
      grayTrim.listings.every(
        (listing) => listing.exteriorColor?.toLowerCase().includes("gray") === true,
      ),
    ).toBe(true);
    const blackInterior = await adapter.searchVehicles(filters({ interiorColor: "BLACK" }));
    expect(blackInterior.listings.length).toBeGreaterThan(0);
    expect(blackInterior.listings.every((listing) => listing.interiorColor === "Black")).toBe(true);
  });

  it("combines filters", async () => {
    const result = await adapter.searchVehicles(
      filters({ make: "toyota", fuelType: "hybrid", minYear: 2021 }),
    );
    expect(result.listings.map((listing) => listing.providerListingId)).toEqual(["mock-019"]);
  });

  it("handles location text filters and provider IDs", async () => {
    const texas = await adapter.searchVehicles(filters({ location: { state: "tx" } }));
    expect(texas.listings.map((listing) => listing.providerListingId)).toEqual([
      "mock-001",
      "mock-012",
      "mock-022",
    ]);
    const austin = await adapter.searchVehicles(
      filters({ location: { city: "austin", state: "TX", postalCode: "78701" } }),
    );
    expect(austin.listings.map((listing) => listing.providerListingId)).toEqual(["mock-001"]);
    const excluded = await adapter.searchVehicles(filters({ providerIds: ["other"] }));
    expect(excluded.listings).toEqual([]);
    expect(excluded.total).toBe(0);
    const included = await adapter.searchVehicles(filters({ providerIds: ["mock"] }));
    expect(included.total).toBe(25);
  });

  it("paginates with stable non-overlapping pages", async () => {
    const first = await adapter.searchVehicles(filters(), { limit: 10 });
    expect(first.total).toBe(25);
    expect(first.listings).toHaveLength(10);
    expect(first.nextCursor).toBe("10");

    const second = await adapter.searchVehicles(filters(), { limit: 10, cursor: first.nextCursor });
    expect(second.listings).toHaveLength(10);
    expect(second.nextCursor).toBe("20");
    const third = await adapter.searchVehicles(filters(), { limit: 10, cursor: second.nextCursor });
    expect(third.listings).toHaveLength(5);
    expect(third.nextCursor).toBeNull();

    const allIds = [...first.listings, ...second.listings, ...third.listings].map(
      (listing) => listing.providerListingId,
    );
    expect(allIds).toHaveLength(25);
    expect(new Set(allIds).size).toBe(25);
  });

  it("rejects malformed paging options and cursors with a typed error", async () => {
    await expect(
      adapter.searchVehicles(filters(), { cursor: "not-a-number" }),
    ).rejects.toMatchObject({ name: "ProviderError", code: "invalid_request" });
    await expect(adapter.searchVehicles(filters(), { limit: 0 })).rejects.toBeInstanceOf(
      ProviderError,
    );
  });
});

describe("mock provider details", () => {
  it("returns found, not found, and explicitly unavailable outcomes", async () => {
    const found = await adapter.getVehicleDetails("mock-001");
    expect(found.outcome).toBe("found");
    if (found.outcome === "found") {
      expect(found.listing.providerListingId).toBe("mock-001");
    }

    expect(await adapter.getVehicleDetails("mock-999")).toEqual({ outcome: "not_found" });
    expect(await adapter.getVehicleDetails("mock-024")).toEqual({ outcome: "unavailable" });
  });

  it("rejects malformed listing IDs as invalid requests", async () => {
    await expect(adapter.getVehicleDetails("")).rejects.toMatchObject({
      name: "ProviderError",
      code: "invalid_request",
    });
  });
});

describe("mock provider normalization and error taxonomy", () => {
  it("strips VIN and unknown fields from raw payloads", () => {
    const raw = {
      ...MOCK_RAW_LISTINGS[0],
      vin: "SENTINEL-VIN-SHOULD-BE-STRIPPED",
      providerInternalField: "not allowed in normalized output",
    };
    const normalized = adapter.normalizeVehicleData(raw);
    expect(Object.keys(normalized)).not.toContain("vin");
    expect(JSON.stringify(normalized)).not.toContain("SENTINEL-VIN-SHOULD-BE-STRIPPED");
    expect(JSON.stringify(normalized)).not.toContain("providerInternalField");
  });

  it("rejects malformed raw payloads without echoing the payload", () => {
    for (const invalid of [
      null,
      undefined,
      "string payload",
      [],
      { providerListingId: "bad" },
      { ...MOCK_RAW_LISTINGS[0], listingUrl: "not-a-url" },
      { ...MOCK_RAW_LISTINGS[0], price: -1 },
    ]) {
      expect(() => adapter.normalizeVehicleData(invalid)).toThrowError(ProviderError);
      try {
        adapter.normalizeVehicleData(invalid);
      } catch (error) {
        expect(isProviderError(error)).toBe(true);
        if (isProviderError(error)) {
          expect(error.code).toBe("malformed_response");
          expect(error.providerId).toBe("mock");
          expect(error.message).not.toContain("not-a-url");
          expect(error.message).not.toContain("SENTINEL");
        }
      }
    }
  });

  it("simulates each typed failure mode without reporting unavailability", async () => {
    const retryableCodes = new Set(["timeout", "rate_limited", "provider_unreachable"]);
    for (const code of PROVIDER_ERROR_CODES) {
      const failing = createMockProviderAdapter({ failureMode: code });
      await expect(failing.searchVehicles(filters())).rejects.toMatchObject({
        name: "ProviderError",
        code,
        providerId: "mock",
        retryable: retryableCodes.has(code),
      });
      await expect(failing.getVehicleDetails("mock-001")).rejects.toMatchObject({
        name: "ProviderError",
        code,
      });
      const status = await failing.getProviderStatus();
      expect(status.providerId).toBe("mock");
      expect(status.status).toBe("error");
      expect(status.message).toContain(code === "rate_limited" ? "rate limit" : "simulated");
    }
  });

  it("reports healthy status in normal operation", async () => {
    const status = await adapter.getProviderStatus();
    expect(status.providerId).toBe("mock");
    expect(status.status).toBe("ok");
    expect(status.message).toBeNull();
    expect(Number.isNaN(Date.parse(status.checkedAt))).toBe(false);
  });
});
