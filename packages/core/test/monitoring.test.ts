import { type NormalizedListing, normalizedListingSchema } from "@cartracker/domain";
import { describe, expect, it } from "vitest";
import {
  type MonitoringSnapshot,
  computeRetryBackoffMs,
  outcomeForProviderErrorCode,
  planExplicitUnavailableRefresh,
  planFailedRefresh,
  planFoundListingRefresh,
  retryDelayForError,
} from "../src/index.js";
import { makeListing } from "./helpers.js";

function snapshot(overrides: Partial<NormalizedListing> = {}): MonitoringSnapshot {
  const listing = makeListing("p1", "a", overrides);
  return {
    listing: {
      id: 7,
      providerId: "p1",
      providerListingId: "a",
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
      images: listing.imageUrls,
      status: "active",
      lastCheckedAt: "2026-12-29T00:00:00.000Z",
    },
    vehicle: {
      id: 11,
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
    },
  };
}

function initialListing(): NormalizedListing {
  return normalizedListingSchema.parse(makeListing("p1", "a"));
}

describe("found listing refresh planning", () => {
  it("reports unchanged and records an initial price observation without change events", () => {
    const previous = snapshot();
    const plan = planFoundListingRefresh(previous, initialListing(), {
      checkedAt: "2026-12-30T00:00:00.000Z",
      hasPriceHistory: false,
    });
    expect(plan.outcome).toBe("unchanged");
    expect(plan.events).toEqual([]);
    expect(plan.vehicleUpdate).toBeNull();
    expect(plan.priceObservation).toMatchObject({
      priceCents: 2_000_000,
      observedAt: "2026-12-30T00:00:00.000Z",
    });
    expect(plan.listingUpdate).toMatchObject({
      currentPriceCents: 2_000_000,
      status: "active",
    });
    expect(plan.listingUpdate.lastUpdatedAt).toBeUndefined();
  });

  it("does not record a duplicate price observation when history exists and nothing changed", () => {
    const plan = planFoundListingRefresh(snapshot(), initialListing(), {
      checkedAt: "2026-12-30T00:00:00.000Z",
      hasPriceHistory: true,
    });
    expect(plan.priceObservation).toBeNull();
    expect(plan.outcome).toBe("unchanged");
  });

  it("detects price decreases and increases with previous price and price history", () => {
    const decreasedListing = initialListing();
    decreasedListing.price = 1_800_000;
    const decreased = planFoundListingRefresh(snapshot(), decreasedListing, {
      checkedAt: "2026-12-30T00:00:00.000Z",
      hasPriceHistory: true,
    });
    expect(decreased.outcome).toBe("changed");
    expect(decreased.listingUpdate.currentPriceCents).toBe(1_800_000);
    expect(decreased.listingUpdate.previousPriceCents).toBe(2_000_000);
    expect(decreased.priceObservation?.priceCents).toBe(1_800_000);
    expect(decreased.events).toHaveLength(1);
    expect(decreased.events[0]).toMatchObject({
      changeType: "price_decreased",
      oldValue: 2_000_000,
      newValue: 1_800_000,
    });

    const increasedPrevious = snapshot({ price: 1_800_000 });
    increasedPrevious.listing.previousPriceCents = 2_000_000;
    const increased = planFoundListingRefresh(increasedPrevious, initialListing(), {
      checkedAt: "2026-12-30T00:00:00.000Z",
      hasPriceHistory: true,
    });
    expect(increased.outcome).toBe("changed");
    expect(increased.events[0]).toMatchObject({
      changeType: "price_increased",
      oldValue: 1_800_000,
      newValue: 2_000_000,
    });
    expect(increased.priceObservation?.priceCents).toBe(2_000_000);
  });

  it("detects significant listing and vehicle attribute changes", () => {
    const changed = initialListing();
    changed.mileage = 31_500;
    changed.condition = "certified_used";
    changed.sellerName = "Another Seller";
    changed.trim = "XLE";
    changed.exteriorColor = "Blue";
    changed.location = {
      city: "Dallas",
      state: "TX",
      postalCode: "75201",
      latitude: 32.7808,
      longitude: -96.802,
    };
    changed.price = 1_900_000;
    const plan = planFoundListingRefresh(snapshot(), changed, {
      checkedAt: "2026-12-30T00:00:00.000Z",
      hasPriceHistory: true,
    });
    expect(plan.outcome).toBe("changed");
    expect(plan.vehicleUpdate).toMatchObject({ trim: "XLE", exteriorColor: "Blue" });
    expect(plan.events.map((event) => event.changeType).sort()).toEqual(
      [
        "condition_changed",
        "exterior_color_changed",
        "location_changed",
        "mileage_changed",
        "price_decreased",
        "seller_changed",
        "trim_changed",
      ].sort(),
    );
    for (const event of plan.events) {
      expect(event.idempotencyKey).toContain(`listing:7:${event.changeType}:`);
    }
  });

  it("treats explicit unavailable/removed/sold listing statuses as unavailability signals", () => {
    for (const [listingStatus, expectedStatus, expectedEvent] of [
      ["unavailable", "unavailable", "listing_unavailable"],
      ["removed", "removed", "listing_removed"],
      ["sold", "sold", "listing_sold"],
    ] as const) {
      const listing = initialListing();
      listing.listingStatus = listingStatus;
      const plan = planFoundListingRefresh(snapshot(), listing, {
        checkedAt: "2026-12-30T00:00:00.000Z",
        hasPriceHistory: true,
      });
      expect(plan.outcome).toBe("explicitly_unavailable");
      expect(plan.listingUpdate.status).toBe(expectedStatus);
      expect(plan.priceObservation).toBeNull();
      expect(plan.events[0]).toMatchObject({
        changeType: expectedEvent,
        oldValue: { status: "active" },
        newValue: { status: expectedStatus },
      });
    }
  });

  it("preserves unknown listing status and reactivates explicitly unavailable listings", () => {
    const unknownStatus = initialListing();
    unknownStatus.listingStatus = "unknown";
    const preserve = planFoundListingRefresh(snapshot(), unknownStatus, {
      checkedAt: "2026-12-30T00:00:00.000Z",
      hasPriceHistory: true,
    });
    expect(preserve.outcome).toBe("unchanged");
    expect(preserve.listingUpdate.status).toBe("active");

    const unavailable = snapshot();
    unavailable.listing.status = "unavailable";
    const reactivated = planFoundListingRefresh(unavailable, initialListing(), {
      checkedAt: "2026-12-30T00:00:00.000Z",
      hasPriceHistory: true,
    });
    expect(reactivated.outcome).toBe("changed");
    expect(reactivated.listingUpdate.status).toBe("active");
    expect(reactivated.events[0]).toMatchObject({
      changeType: "listing_available",
      oldValue: { status: "unavailable" },
      newValue: { status: "active" },
    });
  });

  it("updates explicit unavailability without touching price history and is idempotent", () => {
    const first = planExplicitUnavailableRefresh(
      snapshot(),
      "not_found",
      "2026-12-30T00:00:00.000Z",
    );
    expect(first.outcome).toBe("explicitly_unavailable");
    expect(first.listingUpdate).toMatchObject({
      status: "removed",
      lastUpdatedAt: "2026-12-30T00:00:00.000Z",
    });
    expect(first.events[0]?.changeType).toBe("listing_removed");

    const alreadyRemoved = snapshot();
    alreadyRemoved.listing.status = "removed";
    alreadyRemoved.listing.lastCheckedAt = "2026-12-30T00:00:00.000Z";
    const repeat = planExplicitUnavailableRefresh(
      alreadyRemoved,
      "not_found",
      "2026-12-30T01:00:00.000Z",
    );
    expect(repeat.events).toEqual([]);
    expect(repeat.listingUpdate.lastUpdatedAt).toBeUndefined();
  });

  it("uses previous-check version in idempotency keys", () => {
    const changed = initialListing();
    changed.price = 1_900_000;
    const first = planFoundListingRefresh(snapshot(), changed, {
      checkedAt: "2026-12-30T00:00:00.000Z",
      hasPriceHistory: true,
    });
    const sameSnapshot = planFoundListingRefresh(snapshot(), changed, {
      checkedAt: "2026-12-30T01:00:00.000Z",
      hasPriceHistory: true,
    });
    expect(first.events[0]?.idempotencyKey).toBe(sameSnapshot.events[0]?.idempotencyKey);

    const later = snapshot();
    later.listing.lastCheckedAt = "2026-12-31T00:00:00.000Z";
    const laterPlan = planFoundListingRefresh(later, changed, {
      checkedAt: "2026-12-31T00:00:00.000Z",
      hasPriceHistory: true,
    });
    expect(laterPlan.events[0]?.idempotencyKey).not.toBe(first.events[0]?.idempotencyKey);
  });

  it("never changes status or fields for failed-check planning", () => {
    const plan = planFailedRefresh(snapshot(), "2026-12-30T00:00:00.000Z");
    expect(plan.events).toEqual([]);
    expect(plan.priceObservation).toBeNull();
    expect(plan.vehicleUpdate).toBeNull();
    expect(plan.listingUpdate).toEqual({});
  });
});

describe("provider failure classification", () => {
  it("maps every provider error code to an explicit refresh outcome", () => {
    expect(outcomeForProviderErrorCode("timeout")).toBe("fetch_error");
    expect(outcomeForProviderErrorCode("invalid_request")).toBe("fetch_error");
    expect(outcomeForProviderErrorCode("unexpected_error")).toBe("fetch_error");
    expect(outcomeForProviderErrorCode("error")).toBe("fetch_error");
    expect(outcomeForProviderErrorCode("rate_limited")).toBe("rate_limited");
    expect(outcomeForProviderErrorCode("auth_failed")).toBe("auth_failure");
    expect(outcomeForProviderErrorCode("provider_unreachable")).toBe("provider_outage");
    expect(outcomeForProviderErrorCode("malformed_response")).toBe("malformed_response");
  });
});

describe("retry backoff", () => {
  it("uses exponential backoff with bounded jitter", () => {
    expect(
      computeRetryBackoffMs(1, { baseDelayMs: 1000, maxDelayMs: 10_000, random: () => 0.5 }),
    ).toBe(750);
    expect(
      computeRetryBackoffMs(2, { baseDelayMs: 1000, maxDelayMs: 10_000, random: () => 0.5 }),
    ).toBe(1500);
    expect(
      computeRetryBackoffMs(10, { baseDelayMs: 1000, maxDelayMs: 10_000, random: () => 1 }),
    ).toBe(10_000);
    expect(computeRetryBackoffMs(1, { baseDelayMs: 0, maxDelayMs: 10_000 })).toBe(0);
    expect(() => computeRetryBackoffMs(0, { baseDelayMs: 100, maxDelayMs: 1000 })).toThrow(
      RangeError,
    );
  });

  it("respects provider Retry-After hints when they are longer than backoff", () => {
    expect(
      retryDelayForError(1, 2, { baseDelayMs: 100, maxDelayMs: 10_000, random: () => 0.5 }),
    ).toBe(2000);
    expect(
      retryDelayForError(1, null, { baseDelayMs: 100, maxDelayMs: 10_000, random: () => 0.5 }),
    ).toBe(75);
  });
});
