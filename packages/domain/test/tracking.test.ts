import { describe, expect, it } from "vitest";
import {
  compareTrackedResponseSchema,
  createTrackedVehicleRequestSchema,
  recordRecentlyViewedRequestSchema,
  TRACKING_STATUS_VALUES,
  trackedListingSchema,
  trackingNotesSchema,
  trackingStatusSchema,
  updateTrackedVehicleRequestSchema,
} from "../src/tracking.js";

describe("tracking schemas", () => {
  it("trims notes, maps blank notes to null, and enforces maximum length", () => {
    expect(trackingNotesSchema.parse("  call seller  ")).toBe("call seller");
    expect(trackingNotesSchema.parse("   ")).toBeNull();
    expect(trackingNotesSchema.parse(null)).toBeNull();
    expect(() => trackingNotesSchema.parse("x".repeat(2001))).toThrow();
  });

  it("validates tracking statuses and create requests", () => {
    expect(TRACKING_STATUS_VALUES).toEqual([
      "Interested",
      "Contacted seller",
      "Scheduled test drive",
      "Test driven",
      "Under consideration",
      "Purchased",
      "Rejected",
    ]);
    expect(trackingStatusSchema.parse("Test driven")).toBe("Test driven");
    expect(() => trackingStatusSchema.parse("Nope")).toThrow();

    expect(
      createTrackedVehicleRequestSchema.parse({
        providerId: "mock",
        providerListingId: "mock-001",
        notes: "  Watch price ",
      }),
    ).toEqual({
      providerId: "mock",
      providerListingId: "mock-001",
      notes: "Watch price",
    });

    expect(
      createTrackedVehicleRequestSchema.safeParse({
        providerId: "mock",
        providerListingId: "mock-001",
        vin: "1HGCM82633A004352",
      }).success,
    ).toBe(false);
  });

  it("requires at least one field on tracked updates and rejects unknown fields", () => {
    expect(() => updateTrackedVehicleRequestSchema.parse({})).toThrow();
    expect(() => updateTrackedVehicleRequestSchema.parse({ notes: null })).not.toThrow();
    expect(updateTrackedVehicleRequestSchema.parse({ status: "Purchased" })).toEqual({
      status: "Purchased",
    });
    expect(() => updateTrackedVehicleRequestSchema.parse({ vin: "1HGCM82633A004352" })).toThrow();
  });

  it("rejects VINs and unknown keys on recently-viewed payloads", () => {
    const listing = {
      id: null,
      vehicleId: null,
      providerId: "mock",
      providerListingId: "mock-001",
      year: 2022,
      make: "Toyota",
      model: "Camry",
      trim: null,
      exteriorColor: null,
      interiorColor: null,
      transmission: "automatic",
      drivetrain: "fwd",
      fuelType: "gasoline",
      engine: null,
      bodyStyle: "sedan",
      condition: "used",
      mileage: 10_000,
      price: 2_000_000,
      previousPrice: null,
      sellerName: null,
      location: null,
      listingUrl: "https://example.invalid/mock/mock-001",
      imageUrls: [],
      dateFirstObserved: "2026-12-01T00:00:00.000Z",
      dateLastUpdated: "2026-12-01T00:00:00.000Z",
      listingStatus: "active",
      dataSource: "mock",
    };
    expect(recordRecentlyViewedRequestSchema.safeParse({ listing }).success).toBe(true);
    expect(
      recordRecentlyViewedRequestSchema.safeParse({
        listing: { ...listing, vin: "1HGCM82633A004352" },
      }).success,
    ).toBe(false);
  });

  it("validates stored listing statuses and comparison payloads", () => {
    expect(
      trackedListingSchema.safeParse({
        id: 1,
        providerId: "mock",
        providerListingId: "mock-001",
        currentPriceCents: null,
        previousPriceCents: null,
        mileage: null,
        condition: null,
        seller: null,
        city: null,
        state: null,
        postalCode: null,
        listingUrl: null,
        imageUrls: [],
        status: null,
        firstObservedAt: "2026-12-01T00:00:00.000Z",
        lastUpdatedAt: "2026-12-01T00:00:00.000Z",
        lastCheckedAt: null,
        lastCheckOutcome: null,
      }).success,
    ).toBe(true);
    expect(compareTrackedResponseSchema.safeParse({ items: [], rows: [] }).success).toBe(false);
  });
});
