import { describe, expect, it } from "vitest";
import {
  ProviderError,
  type ProviderSearchResult,
  type SearchQuery,
  searchQuerySchema,
} from "@cartracker/domain";
import { MockProviderAdapter } from "@cartracker/provider-mock";
import {
  ProviderRegistry,
  SearchInputError,
  createSearchCoordinator,
  filterListings,
  enrichListingsWithDistance,
  sortListings,
  type SearchListing,
} from "../src/index.js";
import { FakeAdapter, captureLogger, listingsAdapter, makeListing } from "./helpers.js";

const query = (input: Record<string, unknown> = {}): SearchQuery => searchQuerySchema.parse(input);
const ids = (listings: readonly { providerListingId: string }[]): string[] =>
  listings.map((listing) => listing.providerListingId);

function coordinatorWith(
  adapters: FakeAdapter[],
  options: Partial<Parameters<typeof createSearchCoordinator>[0]> = {},
) {
  const captured = captureLogger();
  const coordinator = createSearchCoordinator({
    registry: new ProviderRegistry(adapters),
    logger: captured.logger,
    ...options,
  });
  return { coordinator, captured };
}

describe("search filters", () => {
  const catalog = [
    makeListing("p1", "a", {
      year: 2020,
      make: "Toyota",
      model: "Camry",
      price: 2_000_000,
      mileage: 30_000,
      condition: "used",
      transmission: "automatic",
      drivetrain: "fwd",
      fuelType: "gasoline",
      bodyStyle: "sedan",
      exteriorColor: "Blue",
      interiorColor: "Black",
    }),
    makeListing("p1", "b", {
      year: 2022,
      make: "Toyota",
      model: "RAV4",
      price: 3_000_000,
      mileage: 15_000,
      condition: "certified_used",
      transmission: "cvt",
      drivetrain: "awd",
      fuelType: "hybrid",
      bodyStyle: "suv",
      exteriorColor: "Red",
      interiorColor: "Gray",
    }),
    makeListing("p1", "c", {
      year: 2019,
      make: "Ford",
      model: "F-150",
      price: null,
      mileage: null,
      condition: "used",
      transmission: "automatic",
      drivetrain: "4wd",
      fuelType: "gasoline",
      bodyStyle: "truck",
      exteriorColor: null,
      interiorColor: null,
      location: null,
    }),
    makeListing("p1", "d", {
      year: null,
      make: "Honda",
      model: "Civic",
      price: 2_500_000,
      mileage: 0,
      condition: "unknown",
      transmission: "unknown",
      drivetrain: "unknown",
      fuelType: "unknown",
      bodyStyle: "unknown",
      exteriorColor: "White",
      interiorColor: null,
      location: {
        city: "Austin",
        state: "TX",
        postalCode: "78701",
        latitude: null,
        longitude: null,
      },
    }),
  ];
  const adapter = listingsAdapter("p1", catalog);
  const { coordinator } = coordinatorWith([adapter]);

  async function searchIds(input: Record<string, unknown>): Promise<string[]> {
    const result = await coordinator.search(query({ sort: "price_asc", ...input }));
    return ids(result.listings);
  }

  it("filters make/model with case-insensitive partial matches", async () => {
    expect(await searchIds({ make: "TOY" })).toEqual(["a", "b"]);
    expect(await searchIds({ model: "cam" })).toEqual(["a"]);
  });

  it("filters numeric ranges inclusively and excludes unknown values", async () => {
    expect(await searchIds({ minYear: 2021 })).toEqual(["b"]);
    expect(await searchIds({ maxYear: 2020 })).toEqual(["a", "c"]);
    expect(await searchIds({ minPrice: 2_500_000 })).toEqual(["d", "b"]);
    expect(await searchIds({ maxPrice: 2_000_000 })).toEqual(["a"]);
    expect(await searchIds({ maxMileage: 0 })).toEqual(["d"]);
    expect(await searchIds({ maxMileage: 20_000 })).toEqual(["d", "b"]);
  });

  it("filters enum attributes and treats unknown as null-or-unknown", async () => {
    expect(await searchIds({ condition: "used" })).toEqual(["a", "c"]);
    expect(await searchIds({ condition: "certified_used" })).toEqual(["b"]);
    expect(await searchIds({ condition: "unknown" })).toEqual(["d"]);
    expect(await searchIds({ transmission: "cvt" })).toEqual(["b"]);
    expect(await searchIds({ drivetrain: "4wd" })).toEqual(["c"]);
    expect(await searchIds({ fuelType: "hybrid" })).toEqual(["b"]);
    expect(await searchIds({ bodyStyle: "truck" })).toEqual(["c"]);
    expect(await searchIds({ fuelType: "unknown" })).toEqual(["d"]);
  });

  it("filters color text case-insensitively and excludes missing colors", async () => {
    expect(await searchIds({ exteriorColor: "blue" })).toEqual(["a"]);
    expect(await searchIds({ interiorColor: "gray" })).toEqual(["b"]);
    expect(await searchIds({ exteriorColor: "white" })).toEqual(["d"]);
  });

  it("combines multiple filters", async () => {
    expect(await searchIds({ make: "toyota", fuelType: "hybrid" })).toEqual(["b"]);
    expect(await searchIds({ make: "toyota", maxMileage: 20_000 })).toEqual(["b"]);
    expect(await searchIds({ make: "toyota", condition: "used" })).toEqual(["a"]);
  });

  it("restricts adapters and results by providerIds", async () => {
    const p2 = listingsAdapter("p2", [makeListing("p2", "z")]);
    const p1 = listingsAdapter("p1", [makeListing("p1", "a")]);
    const { coordinator: twoProviders } = coordinatorWith([p1, p2]);
    const result = await twoProviders.search(query({ providerIds: ["p1"] }));
    expect(ids(result.listings)).toEqual(["a"]);
    expect(p2.calls).toBe(0);
    expect(result.providerStatuses.map((status) => status.providerId)).toEqual(["p1"]);
  });
});

describe("sorting", () => {
  function listing(
    providerId: string,
    providerListingId: string,
    overrides: Partial<SearchListing>,
  ): SearchListing {
    return {
      ...makeListing(providerId, providerListingId),
      distanceMiles: null,
      ...overrides,
    };
  }

  it("sorts price, mileage, and year ascending/descending with nulls last", () => {
    const listings = [
      listing("p", "missing", { price: null, mileage: null, year: null }),
      listing("p", "high", { price: 300, mileage: 300, year: 2022 }),
      listing("p", "low", { price: 100, mileage: 100, year: 2020 }),
      listing("p", "mid", { price: 200, mileage: 200, year: 2021 }),
    ];
    expect(ids(sortListings(listings, "price_asc"))).toEqual(["low", "mid", "high", "missing"]);
    expect(ids(sortListings(listings, "price_desc"))).toEqual(["high", "mid", "low", "missing"]);
    expect(ids(sortListings(listings, "mileage_asc"))).toEqual(["low", "mid", "high", "missing"]);
    expect(ids(sortListings(listings, "mileage_desc"))).toEqual(["high", "mid", "low", "missing"]);
    expect(ids(sortListings(listings, "year_asc"))).toEqual(["low", "mid", "high", "missing"]);
    expect(ids(sortListings(listings, "year_desc"))).toEqual(["high", "mid", "low", "missing"]);
  });

  it("sorts by date listed using dateFirstObserved", () => {
    const listings = [
      listing("p", "newest", { dateFirstObserved: "2026-12-01T00:00:00.000Z" }),
      listing("p", "oldest", { dateFirstObserved: "2026-10-01T00:00:00.000Z" }),
      listing("p", "middle", { dateFirstObserved: "2026-11-01T00:00:00.000Z" }),
    ];
    expect(ids(sortListings(listings, "date_listed_asc"))).toEqual(["oldest", "middle", "newest"]);
    expect(ids(sortListings(listings, "date_listed_desc"))).toEqual(["newest", "middle", "oldest"]);
  });

  it("sorts by distance with missing distances last in both directions", () => {
    const listings = [
      listing("p", "missing", { distanceMiles: null }),
      listing("p", "far", { distanceMiles: 50 }),
      listing("p", "near", { distanceMiles: 5 }),
      listing("p", "middle", { distanceMiles: 20 }),
    ];
    expect(ids(sortListings(listings, "distance_asc"))).toEqual([
      "near",
      "middle",
      "far",
      "missing",
    ]);
    expect(ids(sortListings(listings, "distance_desc"))).toEqual([
      "far",
      "middle",
      "near",
      "missing",
    ]);
  });

  it("breaks ties deterministically by providerId then providerListingId", () => {
    const listings = [
      listing("provider-b", "a", { price: 100 }),
      listing("provider-a", "b", { price: 100 }),
      listing("provider-a", "a", { price: 100 }),
      listing("provider-b", "b", { price: 100 }),
    ];
    expect(ids(sortListings(listings, "price_asc"))).toEqual(["a", "b", "a", "b"]);
    expect(
      sortListings(listings, "price_asc").map(
        (item) => `${item.providerId}/${item.providerListingId}`,
      ),
    ).toEqual(["provider-a/a", "provider-a/b", "provider-b/a", "provider-b/b"]);
  });

  it("does not mutate the input array", () => {
    const listings = [listing("p", "b", { price: 200 }), listing("p", "a", { price: 100 })];
    const sorted = sortListings(listings, "price_asc");
    expect(ids(sorted)).toEqual(["a", "b"]);
    expect(ids(listings)).toEqual(["b", "a"]);
  });
});

describe("pagination", () => {
  it("returns stable non-overlapping pages with total before pagination", async () => {
    const listings = Array.from({ length: 7 }, (_, index) =>
      makeListing("p", `item-${index + 1}`, { price: (index + 1) * 100_000 }),
    );
    const { coordinator } = coordinatorWith([listingsAdapter("p", listings)]);

    const first = await coordinator.search(query({ sort: "price_asc", page: 1, limit: 3 }));
    const second = await coordinator.search(query({ sort: "price_asc", page: 2, limit: 3 }));
    const third = await coordinator.search(query({ sort: "price_asc", page: 3, limit: 3 }));
    const beyond = await coordinator.search(query({ sort: "price_asc", page: 4, limit: 3 }));

    expect(first.total).toBe(7);
    expect(first.page).toBe(1);
    expect(first.limit).toBe(3);
    expect(ids([...first.listings, ...second.listings, ...third.listings])).toEqual([
      "item-1",
      "item-2",
      "item-3",
      "item-4",
      "item-5",
      "item-6",
      "item-7",
    ]);
    expect(beyond.listings).toEqual([]);
    expect(beyond.total).toBe(7);
  });

  it("follows provider adapters' opaque cursors to collect all pages", async () => {
    const paged = new FakeAdapter("paged", (_filters, options) => {
      const cursor = options?.cursor ?? null;
      if (cursor === null) {
        return {
          listings: [makeListing("paged", "a"), makeListing("paged", "b")],
          nextCursor: "page-2",
          total: 3,
        };
      }
      if (cursor === "page-2") {
        return {
          listings: [makeListing("paged", "c")],
          nextCursor: null,
          total: 3,
        };
      }
      throw new Error("unexpected cursor");
    });
    const { coordinator } = coordinatorWith([paged], { providerPageSize: 2 });
    const result = await coordinator.search(query({ sort: "price_asc", limit: 2, page: 1 }));
    expect(result.total).toBe(3);
    expect(ids(result.listings)).toEqual(["a", "b"]);
    expect(result.providerStatuses[0]).toMatchObject({ outcome: "ok", listingCount: 3 });
    expect(paged.optionsSeen.map((options) => options?.cursor ?? null)).toEqual([null, "page-2"]);
    expect(paged.optionsSeen.every((options) => options?.limit === 2)).toBe(true);
  });

  it("stops after maxProviderPages and caps provider page following", async () => {
    const endless = new FakeAdapter("endless", (_filters, options) => {
      const cursor = options?.cursor ?? null;
      const next = cursor === null ? "1" : String(Number(cursor) + 1);
      return {
        listings: [makeListing("endless", `item-${next}`)],
        nextCursor: next,
        total: null,
      };
    });
    const { coordinator } = coordinatorWith([endless], {
      providerPageSize: 1,
      maxProviderPages: 2,
    });
    const result = await coordinator.search(query({ sort: "price_asc" }));
    expect(result.total).toBe(2);
    expect(endless.calls).toBe(2);
  });
});

describe("provider concurrency, isolation, and statuses", () => {
  it("queries providers concurrently within the configured concurrency bound", async () => {
    let active = 0;
    let maxActive = 0;
    const adapters = ["a", "b", "c", "d", "e"].map(
      (providerId) =>
        new FakeAdapter(providerId, async () => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise((resolve) => setTimeout(resolve, 15));
          active -= 1;
          return {
            listings: [makeListing(providerId, `${providerId}-1`)],
            nextCursor: null,
            total: 1,
          };
        }),
    );
    const { coordinator } = coordinatorWith(adapters, { maxConcurrency: 2 });
    const result = await coordinator.search(query({ sort: "price_asc" }));
    expect(result.total).toBe(5);
    expect(maxActive).toBe(2);
  });

  it("returns partial results with per-provider statuses for failures and timeouts", async () => {
    const good = listingsAdapter("good", [makeListing("good", "good-1")]);
    const slow = new FakeAdapter("slow", async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
      return {
        listings: [makeListing("slow", "slow-1")],
        nextCursor: null,
        total: 1,
      };
    });
    const rateLimited = new FakeAdapter("rate-limited", () => {
      throw new ProviderError("rate_limited", "Too many requests", {
        providerId: "rate-limited",
        retryAfterSeconds: 60,
      });
    });
    const failing = new FakeAdapter("failing", () => {
      throw new Error("transport failed for VIN 1HGCM82633A004352 apiKey=SUPERSECRET");
    });
    const malformed = new FakeAdapter("malformed", () => {
      return { listings: "not-an-array" } as unknown as ProviderSearchResult;
    });
    const { coordinator, captured } = coordinatorWith(
      [good, slow, rateLimited, failing, malformed],
      { providerTimeoutMs: 30 },
    );

    const startedAt = Date.now();
    const result = await coordinator.search(query({ sort: "price_asc" }));
    const elapsedMs = Date.now() - startedAt;

    expect(elapsedMs).toBeLessThan(180);
    expect(ids(result.listings)).toEqual(["good-1"]);
    expect(result.total).toBe(1);
    expect(result.providerStatuses.map((status) => [status.providerId, status.outcome])).toEqual([
      ["good", "ok"],
      ["slow", "timeout"],
      ["rate-limited", "rate_limited"],
      ["failing", "error"],
      ["malformed", "malformed_response"],
    ]);
    expect(
      result.providerStatuses.find((status) => status.providerId === "good")?.message,
    ).toBeNull();
    expect(
      result.providerStatuses.find((status) => status.providerId === "timeout"),
    ).toBeUndefined();
    expect(
      result.providerStatuses.find((status) => status.providerId === "slow")?.message,
    ).toContain("timed out");

    const failingStatus = result.providerStatuses.find((status) => status.providerId === "failing");
    expect(failingStatus?.message).toBeTruthy();
    expect(failingStatus?.message).not.toContain("1HGCM82633A004352");
    expect(failingStatus?.message).toContain("[redacted]");
    expect(failingStatus?.message).not.toContain("SUPERSECRET");

    const serializedLogs = JSON.stringify(captured.logs);
    expect(serializedLogs).not.toContain("1HGCM82633A004352");
    expect(serializedLogs).not.toContain("SUPERSECRET");
    expect(captured.logs).toHaveLength(4);
    expect(captured.logs.every((entry) => typeof entry.context.providerId === "string")).toBe(true);
  });

  it("never invokes disabled providers", async () => {
    const disabled = listingsAdapter("disabled", [makeListing("disabled", "d-1")]);
    const enabled = listingsAdapter("enabled", [makeListing("enabled", "e-1")]);
    const captured = captureLogger();
    const coordinator = createSearchCoordinator({
      registry: new ProviderRegistry([enabled, disabled], {
        enabled: { disabled: false },
      }),
      logger: captured.logger,
    });

    const result = await coordinator.search(query({}));
    expect(ids(result.listings)).toEqual(["e-1"]);
    expect(disabled.calls).toBe(0);
    expect(enabled.calls).toBe(1);
    expect(result.providerStatuses.map((status) => status.providerId)).toEqual(["enabled"]);

    const explicitlyRequested = await coordinator.search(query({ providerIds: ["disabled"] }));
    expect(explicitlyRequested.listings).toEqual([]);
    expect(explicitlyRequested.providerStatuses).toEqual([]);
    expect(disabled.calls).toBe(0);
  });

  it("drops invalid listings, rejects repeated cursors, and never emits VINs", async () => {
    const valid = makeListing("mixed", "valid");
    const withVinField = { ...makeListing("mixed", "vin-ish"), vin: "1HGCM82633A004352" };
    const invalid = { providerId: "mixed", providerListingId: "invalid" };
    const wrongProvider = makeListing("other", "wrong-provider");
    const mixed = new FakeAdapter("mixed", () => ({
      listings: [
        valid,
        withVinField,
        invalid,
        wrongProvider,
      ] as unknown as ProviderSearchResult["listings"],
      nextCursor: null,
      total: 4,
    }));
    const { coordinator, captured } = coordinatorWith([mixed]);
    const result = await coordinator.search(query({ sort: "price_asc" }));

    expect(ids(result.listings)).toEqual(["valid", "vin-ish"]);
    expect(result.providerStatuses[0]).toMatchObject({ outcome: "ok", listingCount: 2 });
    for (const listing of result.listings) {
      expect(JSON.stringify(listing)).not.toContain("1HGCM82633A004352");
      expect(Object.keys(listing)).not.toContain("vin");
    }
    expect(
      captured.logs.some((entry) => entry.message === "Dropped invalid provider listings"),
    ).toBe(true);
    expect(JSON.stringify(captured.logs)).not.toContain("1HGCM82633A004352");

    const repeated = new FakeAdapter("repeated", () => ({
      listings: [makeListing("repeated", "r-1")],
      nextCursor: "same-cursor",
      total: null,
    }));
    const { coordinator: repeatedCoordinator } = coordinatorWith([repeated]);
    const repeatedResult = await repeatedCoordinator.search(query({}));
    expect(repeatedResult.providerStatuses[0]?.outcome).toBe("malformed_response");
    expect(repeatedResult.listings).toEqual([]);
  });
});

describe("US radius search and distance", () => {
  const austinLat = 30.2713;
  const austinLon = -97.7426;
  const listings = [
    makeListing("geo", "exact", {
      location: {
        city: "Austin",
        state: "TX",
        postalCode: "78701",
        latitude: austinLat,
        longitude: austinLon,
      },
    }),
    makeListing("geo", "near", {
      location: {
        city: "Near",
        state: "TX",
        postalCode: "78701",
        latitude: austinLat + 0.5,
        longitude: austinLon,
      },
    }),
    makeListing("geo", "far", {
      location: {
        city: "Far",
        state: "TX",
        postalCode: "78701",
        latitude: austinLat + 1,
        longitude: austinLon,
      },
    }),
    makeListing("geo", "no-coordinates", {
      location: {
        city: "Austin",
        state: "TX",
        postalCode: "78701",
        latitude: null,
        longitude: null,
      },
    }),
    makeListing("geo", "no-location", { location: null }),
  ];
  const { coordinator } = coordinatorWith([listingsAdapter("geo", listings)]);

  it("filters by radius inclusively and excludes listings without coordinates", async () => {
    const fifty = await coordinator.search(
      query({ location: { postalCode: "78701" }, radiusMiles: 50, sort: "distance_asc" }),
    );
    expect(fifty.total).toBe(2);
    expect(ids(fifty.listings)).toEqual(["exact", "near"]);
    expect(fifty.resolvedLocation).toMatchObject({ source: "postal_code", state: "TX" });
    expect(fifty.listings[0]?.distanceMiles).toBeCloseTo(0, 3);
    expect(fifty.listings[1]?.distanceMiles).toBeGreaterThan(30);
    expect(fifty.listings[1]?.distanceMiles).toBeLessThan(40);

    const sixtyNine = await coordinator.search(
      query({ location: { postalCode: "78701" }, radiusMiles: 69, sort: "distance_asc" }),
    );
    expect(ids(sixtyNine.listings)).toEqual(["exact", "near"]);
    const seventy = await coordinator.search(
      query({ location: { postalCode: "78701" }, radiusMiles: 70, sort: "distance_asc" }),
    );
    expect(ids(seventy.listings)).toEqual(["exact", "near", "far"]);
    expect(ids(fifty.listings)).not.toContain("no-coordinates");
    expect(ids(seventy.listings)).not.toContain("no-location");
  });

  it("sorts by distance ascending and descending", async () => {
    const ascending = await coordinator.search(
      query({ location: { postalCode: "78701" }, radiusMiles: 70, sort: "distance_asc" }),
    );
    expect(ids(ascending.listings)).toEqual(["exact", "near", "far"]);
    const descending = await coordinator.search(
      query({ location: { postalCode: "78701" }, radiusMiles: 70, sort: "distance_desc" }),
    );
    expect(ids(descending.listings)).toEqual(["far", "near", "exact"]);
  });

  it("applies radius filtering directly to enriched listings", () => {
    const enriched = enrichListingsWithDistance(listings, {
      latitude: austinLat,
      longitude: austinLon,
      source: "postal_code",
      city: "Austin",
      state: "TX",
      postalCode: "78701",
    }).map((listing) =>
      listing.providerListingId === "near" ? { ...listing, distanceMiles: 50 } : listing,
    );
    const filtered = filterListings(enriched, {
      radiusMiles: 50,
      location: { postalCode: "78701" },
    });
    expect(ids(filtered)).toEqual(["exact", "near"]);
    const justOutside = filterListings(
      enriched.map((listing) =>
        listing.providerListingId === "near" ? { ...listing, distanceMiles: 50.001 } : listing,
      ),
      { radiusMiles: 50, location: { postalCode: "78701" } },
    );
    expect(ids(justOutside)).toEqual(["exact"]);
  });

  it("requires a location for distance sorting", async () => {
    const geo = listingsAdapter("geo", listings);
    const { coordinator: c } = coordinatorWith([geo]);
    await expect(c.search(query({ sort: "distance_asc" }))).rejects.toMatchObject({
      name: "SearchInputError",
      code: "location_required",
    });
    expect(geo.calls).toBe(0);
  });

  it("rejects unknown and ambiguous locations before querying providers", async () => {
    const geo = listingsAdapter("geo", listings);
    const { coordinator: c } = coordinatorWith([geo]);
    await expect(c.search(query({ location: { postalCode: "00000" } }))).rejects.toBeInstanceOf(
      SearchInputError,
    );
    await expect(c.search(query({ location: { city: "Springfield" } }))).rejects.toMatchObject({
      code: "location_ambiguous",
    });
    expect(geo.calls).toBe(0);
  });

  it("searches mock provider listings with ZIP radius and distance sort", async () => {
    const mock = new MockProviderAdapter();
    const captured = captureLogger();
    const c = createSearchCoordinator({
      registry: new ProviderRegistry([mock]),
      providerPageSize: 10,
      logger: captured.logger,
    });

    const near = await c.search(
      query({ location: { postalCode: "78701" }, radiusMiles: 50, sort: "distance_asc" }),
    );
    expect(near.total).toBe(1);
    expect(ids(near.listings)).toEqual(["mock-001"]);
    expect(near.resolvedLocation?.postalCode).toBe("78701");

    const wider = await c.search(
      query({ location: { postalCode: "78701" }, radiusMiles: 200, sort: "distance_asc" }),
    );
    expect(ids(wider.listings)).toEqual(["mock-001", "mock-022", "mock-012"]);

    const toyotas = await c.search(query({ make: "toyota", sort: "price_asc" }));
    expect(ids(toyotas.listings)).toEqual(["mock-001", "mock-019"]);

    const paged = await c.search(query({ sort: "date_listed_desc", page: 1, limit: 10 }));
    expect(paged.total).toBe(25);
    expect(paged.listings).toHaveLength(10);
    expect(paged.providerStatuses[0]).toMatchObject({ outcome: "ok", listingCount: 25 });
  });
});

describe("search coordinator hooks", () => {
  it("invokes the post-processing seam with filtered results before pagination", async () => {
    const listings = Array.from({ length: 5 }, (_, index) =>
      makeListing("p", `item-${index + 1}`, { price: (index + 1) * 100_000 }),
    );
    const seen: Array<{ count: number; query: SearchQuery; hasLocation: boolean }> = [];
    const { coordinator } = coordinatorWith([listingsAdapter("p", listings)], {
      postProcess(processed, context) {
        seen.push({
          count: processed.length,
          query: context.query,
          hasLocation: context.resolvedLocation !== null,
        });
        return [...processed];
      },
    });

    const result = await coordinator.search(query({ sort: "price_asc", page: 1, limit: 2 }));
    expect(result.total).toBe(5);
    expect(ids(result.listings)).toEqual(["item-1", "item-2"]);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.count).toBe(5);
    expect(seen[0]?.query.limit).toBe(2);
    expect(seen[0]?.hasLocation).toBe(false);
  });
});
