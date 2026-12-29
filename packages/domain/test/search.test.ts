import { describe, expect, it } from "vitest";
import {
  DEFAULT_SEARCH_LIMIT,
  DEFAULT_SEARCH_PAGE,
  DEFAULT_SEARCH_RADIUS_MILES,
  DEFAULT_SEARCH_SORT,
  MAX_SEARCH_LIMIT,
  MAX_SEARCH_PAGE,
  MAX_SEARCH_RADIUS_MILES,
  MIN_SEARCH_LIMIT,
  MIN_SEARCH_PAGE,
  MIN_SEARCH_RADIUS_MILES,
  SEARCH_SORT_VALUES,
  searchFiltersSchema,
  searchPaginationSchema,
  searchQuerySchema,
  searchSortSchema,
} from "../src/index.js";

describe("searchFiltersSchema", () => {
  it("parses empty filters with the default radius", () => {
    const filters = searchFiltersSchema.parse({});

    expect(filters.radiusMiles).toBe(DEFAULT_SEARCH_RADIUS_MILES);
    expect(filters.make).toBeUndefined();
    expect(filters.location).toBeUndefined();
    expect(filters.providerIds).toBeUndefined();
  });

  it("parses all supported filters and trims text", () => {
    const filters = searchFiltersSchema.parse({
      make: "  Honda  ",
      model: " Civic ",
      minYear: 2018,
      maxYear: 2024,
      minPrice: 1_000_000,
      maxPrice: 3_000_000,
      maxMileage: 80_000,
      condition: "used",
      transmission: "automatic",
      drivetrain: "awd",
      fuelType: "hybrid",
      bodyStyle: "suv",
      exteriorColor: " Blue ",
      interiorColor: "Black",
      location: { city: " Austin ", state: "tx", postalCode: " 78701 " },
      radiusMiles: 100,
      providerIds: ["mock", "dealer-feed-1"],
    });

    expect(filters.make).toBe("Honda");
    expect(filters.model).toBe("Civic");
    expect(filters.minYear).toBe(2018);
    expect(filters.maxYear).toBe(2024);
    expect(filters.minPrice).toBe(1_000_000);
    expect(filters.maxPrice).toBe(3_000_000);
    expect(filters.maxMileage).toBe(80_000);
    expect(filters.condition).toBe("used");
    expect(filters.transmission).toBe("automatic");
    expect(filters.drivetrain).toBe("awd");
    expect(filters.fuelType).toBe("hybrid");
    expect(filters.bodyStyle).toBe("suv");
    expect(filters.exteriorColor).toBe("Blue");
    expect(filters.interiorColor).toBe("Black");
    expect(filters.location).toEqual({ city: "Austin", state: "TX", postalCode: "78701" });
    expect(filters.radiusMiles).toBe(100);
    expect(filters.providerIds).toEqual(["mock", "dealer-feed-1"]);
  });

  it.each([
    ["make", ""],
    ["make", "   "],
    ["model", ""],
    ["exteriorColor", ""],
    ["interiorColor", ""],
  ])("rejects blank text filter %s=%j", (field, value) => {
    expect(searchFiltersSchema.safeParse({ [field]: value }).success).toBe(false);
  });

  it.each([
    ["minYear", 1899],
    ["maxYear", 2101],
    ["minYear", 2020.5],
    ["minPrice", -1],
    ["maxPrice", -1],
    ["minPrice", 100.5],
    ["maxMileage", -1],
    ["maxMileage", 100.5],
  ])("rejects invalid numeric bound %s=%j", (field, value) => {
    expect(searchFiltersSchema.safeParse({ [field]: value }).success).toBe(false);
  });

  it("accepts boundary numeric values", () => {
    expect(
      searchFiltersSchema.parse({
        minYear: 1900,
        maxYear: 2100,
        minPrice: 0,
        maxPrice: 0,
        maxMileage: 0,
      }),
    ).toMatchObject({
      minYear: 1900,
      maxYear: 2100,
      minPrice: 0,
      maxPrice: 0,
      maxMileage: 0,
    });
  });

  it("accepts equal year bounds and rejects inverted year ranges", () => {
    expect(searchFiltersSchema.safeParse({ minYear: 2020, maxYear: 2020 }).success).toBe(true);
    const reversed = searchFiltersSchema.safeParse({ minYear: 2024, maxYear: 2020 });
    expect(reversed.success).toBe(false);
    if (!reversed.success) {
      expect(reversed.error.issues[0]?.message).toContain("minYear");
    }
  });

  it("rejects inverted price ranges", () => {
    expect(searchFiltersSchema.safeParse({ minPrice: 200, maxPrice: 200 }).success).toBe(true);
    const reversed = searchFiltersSchema.safeParse({ minPrice: 300, maxPrice: 200 });
    expect(reversed.success).toBe(false);
    if (!reversed.success) {
      expect(reversed.error.issues[0]?.message).toContain("minPrice");
    }
  });

  it.each([
    ["condition", "bogus"],
    ["condition", "CPO"],
    ["transmission", "automatic-ish"],
    ["drivetrain", "sideways"],
    ["fuelType", "cold fusion"],
    ["bodyStyle", "spaceship"],
  ])("rejects invalid strict search enum %s=%j", (field, value) => {
    expect(searchFiltersSchema.safeParse({ [field]: value }).success).toBe(false);
  });

  it("accepts canonical search enum values", () => {
    const filters = searchFiltersSchema.parse({
      condition: "certified_used",
      transmission: "dual_clutch",
      drivetrain: "4wd",
      fuelType: "plug_in_hybrid",
      bodyStyle: "truck",
    });
    expect(filters.condition).toBe("certified_used");
    expect(filters.transmission).toBe("dual_clutch");
    expect(filters.drivetrain).toBe("4wd");
    expect(filters.fuelType).toBe("plug_in_hybrid");
    expect(filters.bodyStyle).toBe("truck");
  });

  it("validates radius bounds and integer values", () => {
    expect(searchFiltersSchema.safeParse({ radiusMiles: MIN_SEARCH_RADIUS_MILES }).success).toBe(
      true,
    );
    expect(searchFiltersSchema.safeParse({ radiusMiles: MAX_SEARCH_RADIUS_MILES }).success).toBe(
      true,
    );
    for (const radiusMiles of [0, -1, MAX_SEARCH_RADIUS_MILES + 1, 25.5, "50", Number.NaN]) {
      expect(searchFiltersSchema.safeParse({ radiusMiles }).success).toBe(false);
    }
  });

  it("validates search locations", () => {
    expect(searchFiltersSchema.safeParse({ location: { postalCode: "78701" } }).success).toBe(true);
    expect(searchFiltersSchema.safeParse({ location: { postalCode: "78701-1234" } }).success).toBe(
      true,
    );
    expect(searchFiltersSchema.safeParse({ location: { state: "ca" } }).success).toBe(true);
    expect(searchFiltersSchema.safeParse({ location: { city: "Austin" } }).success).toBe(true);
    expect(
      searchFiltersSchema.safeParse({
        location: { city: "Austin", state: "TX", postalCode: "78701" },
      }).success,
    ).toBe(true);

    expect(searchFiltersSchema.safeParse({ location: {} }).success).toBe(false);
    expect(searchFiltersSchema.safeParse({ location: { city: "   " } }).success).toBe(false);
    expect(searchFiltersSchema.safeParse({ location: { state: "XX" } }).success).toBe(false);
    expect(searchFiltersSchema.safeParse({ location: { postalCode: "7870" } }).success).toBe(false);
  });

  it("validates providerIds (listing sources)", () => {
    expect(searchFiltersSchema.safeParse({ providerIds: ["mock"] }).success).toBe(true);
    expect(searchFiltersSchema.safeParse({ providerIds: [] }).success).toBe(false);
    expect(searchFiltersSchema.safeParse({ providerIds: ["Mock"] }).success).toBe(false);
    expect(searchFiltersSchema.safeParse({ providerIds: ["mock", "bad id"] }).success).toBe(false);
  });
});

describe("searchSortSchema", () => {
  it("accepts every declared sort option", () => {
    for (const sort of SEARCH_SORT_VALUES) {
      expect(searchSortSchema.parse(sort)).toBe(sort);
    }
  });

  it.each(["price", "date_listed", "distance_sideways", "PRICE_ASC", ""])(
    "rejects invalid sort %j",
    (sort) => {
      expect(searchSortSchema.safeParse(sort).success).toBe(false);
    },
  );
});

describe("searchPaginationSchema", () => {
  it("defaults page and limit", () => {
    expect(searchPaginationSchema.parse({})).toEqual({
      page: DEFAULT_SEARCH_PAGE,
      limit: DEFAULT_SEARCH_LIMIT,
    });
  });

  it("accepts boundary page and limit values", () => {
    expect(
      searchPaginationSchema.parse({
        page: MIN_SEARCH_PAGE,
        limit: MIN_SEARCH_LIMIT,
      }),
    ).toEqual({ page: 1, limit: 1 });
    expect(
      searchPaginationSchema.parse({
        page: MAX_SEARCH_PAGE,
        limit: MAX_SEARCH_LIMIT,
      }),
    ).toEqual({ page: MAX_SEARCH_PAGE, limit: MAX_SEARCH_LIMIT });
  });

  it.each([
    { page: 0 },
    { page: -1 },
    { page: 1.5 },
    { page: MAX_SEARCH_PAGE + 1 },
    { limit: 0 },
    { limit: -1 },
    { limit: 1.5 },
    { limit: MAX_SEARCH_LIMIT + 1 },
    { page: "1" },
  ])("rejects invalid pagination %j", (pagination) => {
    expect(searchPaginationSchema.safeParse(pagination).success).toBe(false);
  });
});

describe("searchQuerySchema", () => {
  it("applies defaults for radius, sort, and pagination", () => {
    const query = searchQuerySchema.parse({});

    expect(query.radiusMiles).toBe(DEFAULT_SEARCH_RADIUS_MILES);
    expect(query.sort).toBe(DEFAULT_SEARCH_SORT);
    expect(query.page).toBe(DEFAULT_SEARCH_PAGE);
    expect(query.limit).toBe(DEFAULT_SEARCH_LIMIT);
  });

  it("parses a complete query and validates combined ranges", () => {
    const query = searchQuerySchema.parse({
      make: "Toyota",
      location: { postalCode: "90210" },
      radiusMiles: 25,
      providerIds: ["mock"],
      sort: "distance_asc",
      page: 2,
      limit: 50,
    });

    expect(query.make).toBe("Toyota");
    expect(query.location).toEqual({ postalCode: "90210" });
    expect(query.sort).toBe("distance_asc");
    expect(query.page).toBe(2);
    expect(query.limit).toBe(50);

    expect(searchQuerySchema.safeParse({ minYear: 2024, maxYear: 2020 }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ minPrice: 500, maxPrice: 100 }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ sort: "bogus" }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ limit: 0 }).success).toBe(false);
  });
});
