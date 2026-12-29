import { describe, expect, it } from "vitest";
import { normalizedListingSchema, transientVinSchema, vehicleSchema } from "../src/index.js";

const validListingInput = {
  providerId: "mock",
  providerListingId: "mock-listing-1",
  year: 2022,
  make: "Honda",
  model: "Civic",
  trim: "EX",
  mileage: 15_000,
  price: 2_500_000,
  previousPrice: 2_600_000,
  exteriorColor: "Blue",
  interiorColor: "Black",
  transmission: "automatic",
  drivetrain: "fwd",
  fuelType: "gasoline",
  engine: "2.0L I4",
  bodyStyle: "sedan",
  condition: "used",
  sellerName: "Example Motors",
  location: {
    city: "Austin",
    state: "tx",
    postalCode: "78701",
    latitude: 30.2672,
    longitude: -97.7431,
  },
  listingUrl: "https://example.com/listings/1",
  imageUrls: ["https://example.com/images/1.jpg"],
  dateFirstObserved: "2026-01-02T03:04:05Z",
  dateLastUpdated: "2026-01-03T04:05:06+00:00",
  listingStatus: "active",
  dataSource: "mock",
};

const minimalListingInput = {
  providerId: "mock",
  providerListingId: "mock-listing-2",
  listingUrl: "https://example.com/listings/2",
  dateFirstObserved: "2026-01-02T03:04:05Z",
  dateLastUpdated: "2026-01-02T03:04:05Z",
};

describe("normalizedListingSchema", () => {
  it("parses a fully populated listing and canonicalizes enums/dates", () => {
    const listing = normalizedListingSchema.parse(validListingInput);

    expect(listing.providerId).toBe("mock");
    expect(listing.providerListingId).toBe("mock-listing-1");
    expect(listing.year).toBe(2022);
    expect(listing.make).toBe("Honda");
    expect(listing.model).toBe("Civic");
    expect(listing.mileage).toBe(15_000);
    expect(listing.price).toBe(2_500_000);
    expect(listing.previousPrice).toBe(2_600_000);
    expect(listing.condition).toBe("used");
    expect(listing.transmission).toBe("automatic");
    expect(listing.drivetrain).toBe("fwd");
    expect(listing.fuelType).toBe("gasoline");
    expect(listing.bodyStyle).toBe("sedan");
    expect(listing.location?.state).toBe("TX");
    expect(listing.listingUrl).toBe("https://example.com/listings/1");
    expect(listing.imageUrls).toEqual(["https://example.com/images/1.jpg"]);
    expect(listing.dateFirstObserved).toBe("2026-01-02T03:04:05.000Z");
    expect(listing.dateLastUpdated).toBe("2026-01-03T04:05:06.000Z");
    expect(listing.listingStatus).toBe("active");
    expect(listing.dataSource).toBe("mock");
    expect(listing.id).toBeNull();
    expect(listing.vehicleId).toBeNull();
  });

  it("fills absent optional fields with null/[]/unknown rather than zero or empty string", () => {
    const listing = normalizedListingSchema.parse(minimalListingInput);

    expect(listing.year).toBeNull();
    expect(listing.make).toBeNull();
    expect(listing.model).toBeNull();
    expect(listing.trim).toBeNull();
    expect(listing.exteriorColor).toBeNull();
    expect(listing.interiorColor).toBeNull();
    expect(listing.transmission).toBeNull();
    expect(listing.drivetrain).toBeNull();
    expect(listing.fuelType).toBeNull();
    expect(listing.engine).toBeNull();
    expect(listing.bodyStyle).toBeNull();
    expect(listing.condition).toBeNull();
    expect(listing.sellerName).toBeNull();
    expect(listing.mileage).toBeNull();
    expect(listing.price).toBeNull();
    expect(listing.previousPrice).toBeNull();
    expect(listing.location).toBeNull();
    expect(listing.imageUrls).toEqual([]);
    expect(listing.listingStatus).toBe("unknown");
    expect(listing.dataSource).toBe("unknown");
  });

  it("preserves explicit zero values instead of treating them as unknown", () => {
    const listing = normalizedListingSchema.parse({
      ...minimalListingInput,
      mileage: 0,
      price: 0,
      previousPrice: 0,
    });

    expect(listing.mileage).toBe(0);
    expect(listing.price).toBe(0);
    expect(listing.previousPrice).toBe(0);
  });

  it("normalizes whitespace-only optional text to null", () => {
    const listing = normalizedListingSchema.parse({
      ...minimalListingInput,
      make: "   ",
      model: "",
      trim: "  ",
      engine: "",
    });

    expect(listing.make).toBeNull();
    expect(listing.model).toBeNull();
    expect(listing.trim).toBeNull();
    expect(listing.engine).toBeNull();
  });

  it("maps provider enum aliases and unexpected strings to canonical values", () => {
    const listing = normalizedListingSchema.parse({
      ...validListingInput,
      condition: "Certified Pre-Owned",
      transmission: "Dual-Clutch",
      drivetrain: "All-Wheel Drive",
      fuelType: "Plug-in Hybrid",
      bodyStyle: "Pickup Truck",
      listingStatus: "For Sale",
    });

    expect(listing.condition).toBe("certified_used");
    expect(listing.transmission).toBe("dual_clutch");
    expect(listing.drivetrain).toBe("awd");
    expect(listing.fuelType).toBe("plug_in_hybrid");
    expect(listing.bodyStyle).toBe("truck");
    expect(listing.listingStatus).toBe("active");
  });

  it.each([
    ["condition", "salvage-title-ish"],
    ["transmission", "continuously confused"],
    ["drivetrain", "sideways"],
    ["fuelType", "cold fusion"],
    ["bodyStyle", "spaceship"],
    ["listingStatus", "mystery"],
  ] as const)("maps unexpected %s string to unknown", (field, value) => {
    const listing = normalizedListingSchema.parse({
      ...validListingInput,
      [field]: value,
    });
    expect(listing[field]).toBe("unknown");
  });

  it("rejects non-string enum values", () => {
    expect(normalizedListingSchema.safeParse({ ...validListingInput, condition: 42 }).success).toBe(
      false,
    );
  });

  it("accepts timezone-aware timestamps and normalizes them to UTC", () => {
    const listing = normalizedListingSchema.parse({
      ...minimalListingInput,
      dateFirstObserved: "2026-01-01T02:00:00+02:00",
      dateLastUpdated: "2026-01-01T00:00:00.123Z",
    });

    expect(listing.dateFirstObserved).toBe("2026-01-01T00:00:00.000Z");
    expect(listing.dateLastUpdated).toBe("2026-01-01T00:00:00.123Z");
  });

  it.each([
    "2026-01-01T00:00:00",
    "2026-01-01",
    "2026-13-01T00:00:00Z",
    "2026-02-30T00:00:00Z",
    "not-a-date",
    "",
  ])("rejects invalid or naive date %j", (value) => {
    expect(
      normalizedListingSchema.safeParse({ ...minimalListingInput, dateFirstObserved: value })
        .success,
    ).toBe(false);
    expect(
      normalizedListingSchema.safeParse({ ...minimalListingInput, dateLastUpdated: value }).success,
    ).toBe(false);
  });

  it.each([
    ["price", -1],
    ["price", 10.5],
    ["previousPrice", -1],
    ["previousPrice", 10.5],
    ["mileage", -1],
    ["mileage", 10.5],
    ["year", 1899],
    ["year", 2101],
    ["year", 2020.5],
  ])("rejects invalid %s value %j", (field, value) => {
    expect(
      normalizedListingSchema.safeParse({ ...validListingInput, [field]: value }).success,
    ).toBe(false);
  });

  it("requires provider identity, listing URL, and observation timestamps", () => {
    const { providerId: _providerId, ...withoutProvider } = validListingInput;
    const { providerListingId: _providerListingId, ...withoutProviderListingId } =
      validListingInput;
    const { listingUrl: _listingUrl, ...withoutListingUrl } = validListingInput;
    const { dateFirstObserved: _dateFirstObserved, ...withoutFirstObserved } = validListingInput;
    const { dateLastUpdated: _dateLastUpdated, ...withoutLastUpdated } = validListingInput;

    expect(normalizedListingSchema.safeParse(withoutProvider).success).toBe(false);
    expect(normalizedListingSchema.safeParse(withoutProviderListingId).success).toBe(false);
    expect(normalizedListingSchema.safeParse(withoutListingUrl).success).toBe(false);
    expect(normalizedListingSchema.safeParse(withoutFirstObserved).success).toBe(false);
    expect(normalizedListingSchema.safeParse(withoutLastUpdated).success).toBe(false);
  });

  it.each(["not-a-url", "ftp://example.com/listing", "javascript:alert(1)", ""])(
    "rejects invalid listing URL %j",
    (listingUrl) => {
      expect(
        normalizedListingSchema.safeParse({ ...minimalListingInput, listingUrl }).success,
      ).toBe(false);
    },
  );

  it("rejects invalid image URLs", () => {
    expect(
      normalizedListingSchema.safeParse({
        ...minimalListingInput,
        imageUrls: ["https://example.com/ok.jpg", "not-a-url"],
      }).success,
    ).toBe(false);
  });

  it("accepts null or missing images as an empty list", () => {
    expect(
      normalizedListingSchema.parse({ ...minimalListingInput, imageUrls: null }).imageUrls,
    ).toEqual([]);
  });

  it("validates US location fields", () => {
    const base = { ...minimalListingInput };

    expect(
      normalizedListingSchema.safeParse({
        ...base,
        location: { city: "Austin", state: "tx", postalCode: "78701" },
      }).success,
    ).toBe(true);
    expect(
      normalizedListingSchema.safeParse({
        ...base,
        location: { postalCode: "78701-1234" },
      }).success,
    ).toBe(true);
    expect(
      normalizedListingSchema.safeParse({
        ...base,
        location: { city: "Austin", state: "XX" },
      }).success,
    ).toBe(false);
    expect(
      normalizedListingSchema.safeParse({
        ...base,
        location: { city: "Austin", postalCode: "7870" },
      }).success,
    ).toBe(false);
    expect(
      normalizedListingSchema.safeParse({
        ...base,
        location: { city: "Austin", latitude: 95, longitude: -97 },
      }).success,
    ).toBe(false);
    expect(
      normalizedListingSchema.safeParse({
        ...base,
        location: { city: "Austin", latitude: 30.2 },
      }).success,
    ).toBe(false);
    expect(
      normalizedListingSchema.safeParse({
        ...base,
        location: { city: "Austin", longitude: -97.7 },
      }).success,
    ).toBe(false);
    expect(
      normalizedListingSchema.safeParse({
        ...base,
        location: { city: null, state: null, postalCode: null, latitude: null, longitude: null },
      }).success,
    ).toBe(false);
    expect(
      normalizedListingSchema.safeParse({
        ...base,
        location: {},
      }).success,
    ).toBe(false);
  });

  it("has no VIN field and strips any VIN supplied by untrusted input", () => {
    expect(Object.keys(normalizedListingSchema.shape)).not.toContain("vin");
    expect(Object.keys(normalizedListingSchema.shape)).not.toContain("VIN");

    const parsed = normalizedListingSchema.parse({
      ...validListingInput,
      vin: "X".repeat(17),
    }) as unknown as Record<string, unknown>;

    expect("vin" in parsed).toBe(false);
    expect("VIN" in parsed).toBe(false);
  });
});

describe("transientVinSchema", () => {
  it("is separate from persisted schemas and validates VIN shape", () => {
    expect(transientVinSchema.parse(`  ${"x".repeat(17)}  `)).toBe("X".repeat(17));
    expect(transientVinSchema.safeParse("X".repeat(16)).success).toBe(false);
    expect(transientVinSchema.safeParse("X".repeat(18)).success).toBe(false);
    expect(transientVinSchema.safeParse(`${"X".repeat(16)}I`).success).toBe(false);
    expect(transientVinSchema.safeParse(`${"X".repeat(16)}O`).success).toBe(false);
    expect(transientVinSchema.safeParse(`${"X".repeat(16)}Q`).success).toBe(false);
  });
});

describe("vehicleSchema", () => {
  it("parses vehicle attributes with null defaults and an internal id", () => {
    const vehicle = vehicleSchema.parse({ id: 5, make: "Toyota", model: "Camry" });

    expect(vehicle.id).toBe(5);
    expect(vehicle.make).toBe("Toyota");
    expect(vehicle.model).toBe("Camry");
    expect(vehicle.year).toBeNull();
    expect(vehicle.trim).toBeNull();
    expect(vehicle.condition).toBeNull();
  });

  it("requires a positive integer internal id", () => {
    expect(vehicleSchema.safeParse({ id: 0 }).success).toBe(false);
    expect(vehicleSchema.safeParse({ id: -1 }).success).toBe(false);
    expect(vehicleSchema.safeParse({ id: 1.5 }).success).toBe(false);
    expect(vehicleSchema.safeParse({ id: "5" }).success).toBe(false);
  });

  it("has no VIN field and strips any VIN supplied by untrusted input", () => {
    expect(Object.keys(vehicleSchema.shape)).not.toContain("vin");
    const parsed = vehicleSchema.parse({ id: 1, vin: "X".repeat(17) }) as unknown as Record<
      string,
      unknown
    >;
    expect("vin" in parsed).toBe(false);
  });
});
