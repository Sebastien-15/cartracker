import { trackedVehicleSchema } from "@cartracker/domain";
import { describe, expect, it } from "vitest";
import { buildComparisonRows } from "../src/comparison.js";

function makeTracked(overrides: Record<string, unknown> = {}) {
  const listing =
    overrides.listing === undefined
      ? {
          id: 1,
          providerId: "mock",
          providerListingId: "mock-1",
          currentPriceCents: 2_500_000,
          previousPriceCents: null,
          mileage: 12_000,
          condition: "used",
          seller: "Synthetic Seller",
          city: "Austin",
          state: "TX",
          postalCode: "78701",
          listingUrl: "https://example.invalid/mock/mock-1",
          imageUrls: [],
          status: "active",
          firstObservedAt: "2026-12-01T00:00:00.000Z",
          lastUpdatedAt: "2026-12-01T00:00:00.000Z",
          lastCheckedAt: null,
          lastCheckOutcome: null,
        }
      : overrides.listing;
  return trackedVehicleSchema.parse({
    id: 1,
    vehicleId: 1,
    listingId: 1,
    notes: null,
    status: "Interested",
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    vehicle: {
      id: 1,
      year: 2022,
      make: "Toyota",
      model: "Camry",
      trim: "SE",
      bodyStyle: "sedan",
      transmission: "automatic",
      drivetrain: "fwd",
      fuelType: "gasoline",
      engine: null,
      exteriorColor: "Silver",
      interiorColor: "Black",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T00:00:00.000Z",
    },
    listing,
    ...overrides,
  });
}

describe("buildComparisonRows", () => {
  it("builds side-by-side rows aligned to the requested items", () => {
    const first = makeTracked();
    const second = makeTracked({
      id: 2,
      status: "Contacted seller",
      listing: {
        id: 2,
        providerId: "other",
        providerListingId: "other-2",
        currentPriceCents: 2_200_000,
        previousPriceCents: 2_300_000,
        mileage: null,
        condition: "certified_used",
        seller: null,
        city: null,
        state: null,
        postalCode: null,
        listingUrl: null,
        imageUrls: [],
        status: "unavailable",
        firstObservedAt: "2026-12-02T00:00:00.000Z",
        lastUpdatedAt: "2026-12-02T00:00:00.000Z",
        lastCheckedAt: "2027-01-01T00:00:00.000Z",
        lastCheckOutcome: "unchanged",
      },
    });

    const rows = buildComparisonRows([first, second]);
    const find = (key: string) => rows.find((row) => row.key === key);

    expect(rows.every((row) => row.values.length === 2)).toBe(true);
    expect(find("price")?.values).toEqual([2_500_000, 2_200_000]);
    expect(find("previousPrice")?.values).toEqual([null, 2_300_000]);
    expect(find("mileage")?.values).toEqual([12_000, null]);
    expect(find("year")?.values).toEqual([2022, 2022]);
    expect(find("location")?.values).toEqual(["Austin, TX 78701", null]);
    expect(find("listingStatus")?.values).toEqual(["active", "unavailable"]);
    expect(find("trackingStatus")?.values).toEqual(["Interested", "Contacted seller"]);
    expect(find("source")?.values).toEqual(["mock", "other"]);
  });

  it("handles tracked vehicles without a provider listing", () => {
    const withoutListing = makeTracked({ listingId: null, listing: null });
    const rows = buildComparisonRows([withoutListing, withoutListing]);
    const find = (key: string) => rows.find((row) => row.key === key);
    expect(find("price")?.values).toEqual([null, null]);
    expect(find("trackingStatus")?.values).toEqual(["Interested", "Interested"]);
    expect(find("source")?.values).toEqual([null, null]);
  });
});
