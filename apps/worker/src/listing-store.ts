import type { Repositories } from "@cartracker/db";
import type { NormalizedListing } from "@cartracker/domain";

function providerDisplayName(providerId: string): string {
  const words = providerId.split(/[-_]+/).filter((word) => word.length > 0);
  if (words.length === 0) return providerId;
  return words.map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`).join(" ");
}

function mapListingStatus(
  status: NormalizedListing["listingStatus"],
): "active" | "unavailable" | "sold" | "removed" | null {
  switch (status) {
    case "active":
    case "pending":
      return "active";
    case "unavailable":
      return "unavailable";
    case "sold":
      return "sold";
    case "removed":
      return "removed";
    case "unknown":
      return null;
  }
}

/**
 * Ensure a saved-search match has a local listing/vehicle snapshot. Existing rows are
 * left untouched so saved-search checks can never overwrite monitoring state without
 * recording change events and price history.
 */
export function ensureListingForSavedSearch(
  repos: Repositories,
  listing: NormalizedListing,
  timestamp: string,
): { listingId: number } {
  const existing = repos.listings.getByProviderListingId(
    listing.providerId,
    listing.providerListingId,
  );
  if (existing !== undefined) return { listingId: existing.id };

  if (repos.providers.getById(listing.providerId) === undefined) {
    repos.providers.upsert({
      id: listing.providerId,
      displayName: providerDisplayName(listing.providerId),
    });
  }
  const vehicle = repos.vehicles.create({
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
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  const row = repos.listings.upsert({
    providerId: listing.providerId,
    providerListingId: listing.providerListingId,
    vehicleId: vehicle.id,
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
    images: [...listing.imageUrls],
    status: mapListingStatus(listing.listingStatus),
    firstObservedAt: timestamp,
    lastUpdatedAt: timestamp,
  });
  if (row.currentPriceCents !== null) {
    repos.priceHistory.append({
      listingId: row.id,
      priceCents: row.currentPriceCents,
      observedAt: timestamp,
      idempotencyKey: `listing:${row.id}:initial:${row.currentPriceCents}`,
    });
  }
  return { listingId: row.id };
}
