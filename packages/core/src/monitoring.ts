import { createHash } from "node:crypto";
import type {
  NormalizedListing,
  ProviderErrorCode,
  ProviderId,
  ProviderListingId,
} from "@cartracker/domain";

export const REFRESH_OUTCOMES = [
  "unchanged",
  "changed",
  "explicitly_unavailable",
  "fetch_error",
  "rate_limited",
  "auth_failure",
  "provider_outage",
  "malformed_response",
] as const;

export type RefreshOutcome = (typeof REFRESH_OUTCOMES)[number];

export const FAILED_REFRESH_OUTCOMES: readonly RefreshOutcome[] = [
  "fetch_error",
  "rate_limited",
  "auth_failure",
  "provider_outage",
  "malformed_response",
];

export function isFailureRefreshOutcome(outcome: RefreshOutcome): boolean {
  return FAILED_REFRESH_OUTCOMES.includes(outcome);
}

export function outcomeForProviderErrorCode(code: ProviderErrorCode | "error"): RefreshOutcome {
  switch (code) {
    case "timeout":
      return "fetch_error";
    case "rate_limited":
      return "rate_limited";
    case "auth_failed":
      return "auth_failure";
    case "provider_unreachable":
      return "provider_outage";
    case "malformed_response":
      return "malformed_response";
    case "invalid_request":
    case "unexpected_error":
    case "error":
      return "fetch_error";
  }
}

export type StoredListingStatus = "active" | "unavailable" | "sold" | "removed" | null;

export interface MonitoringListingSnapshot {
  id: number;
  providerId: ProviderId;
  providerListingId: ProviderListingId;
  currentPriceCents: number | null;
  previousPriceCents: number | null;
  mileage: number | null;
  condition: string | null;
  seller: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
  latitude: number | null;
  longitude: number | null;
  listingUrl: string | null;
  images: readonly string[] | null;
  status: StoredListingStatus;
  lastCheckedAt: string | null;
}

export interface MonitoringVehicleSnapshot {
  id: number;
  year: number | null;
  make: string | null;
  model: string | null;
  trim: string | null;
  bodyStyle: string | null;
  transmission: string | null;
  drivetrain: string | null;
  fuelType: string | null;
  engine: string | null;
  exteriorColor: string | null;
  interiorColor: string | null;
}

export interface MonitoringSnapshot {
  listing: MonitoringListingSnapshot;
  vehicle: MonitoringVehicleSnapshot;
}

export interface PlannedChangeEvent {
  changeType: string;
  oldValue: unknown;
  newValue: unknown;
  idempotencyKey: string;
}

export interface PlannedPriceObservation {
  priceCents: number;
  observedAt: string;
  idempotencyKey: string;
}

export interface ListingUpdateValues {
  currentPriceCents?: number | null;
  previousPriceCents?: number | null;
  mileage?: number | null;
  condition?: string | null;
  seller?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  listingUrl?: string | null;
  images?: string[] | null;
  status?: StoredListingStatus;
  lastUpdatedAt?: string;
}

export interface VehicleUpdateValues {
  year: number | null;
  make: string | null;
  model: string | null;
  trim: string | null;
  bodyStyle: string | null;
  transmission: string | null;
  drivetrain: string | null;
  fuelType: string | null;
  engine: string | null;
  exteriorColor: string | null;
  interiorColor: string | null;
}

export interface RefreshPlan {
  outcome: "unchanged" | "changed" | "explicitly_unavailable";
  listingUpdate: ListingUpdateValues;
  vehicleUpdate: VehicleUpdateValues | null;
  priceObservation: PlannedPriceObservation | null;
  events: PlannedChangeEvent[];
}

export interface FoundRefreshOptions {
  checkedAt: string;
  /** Whether at least one price observation already exists for this listing. */
  hasPriceHistory: boolean;
}

export type ExplicitUnavailableSignal = "unavailable" | "not_found" | "sold" | "removed";

const EXPLICIT_STATUS_BY_SIGNAL: Readonly<
  Record<ExplicitUnavailableSignal, Exclude<StoredListingStatus, null>>
> = {
  unavailable: "unavailable",
  not_found: "removed",
  sold: "sold",
  removed: "removed",
};

const STATUS_EVENT_BY_STATUS: Readonly<Record<string, string>> = {
  unavailable: "listing_unavailable",
  removed: "listing_removed",
  sold: "listing_sold",
  active: "listing_available",
};

function stableValue(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableValue(item)).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableValue(record[key])}`).join(",")}}`;
}

function shortHash(value: unknown): string {
  return createHash("sha256").update(stableValue(value)).digest("hex").slice(0, 20);
}

function previousVersion(previous: MonitoringListingSnapshot): string {
  return previous.lastCheckedAt ?? "never";
}

function changeIdempotencyKey(
  previous: MonitoringListingSnapshot,
  changeType: string,
  oldValue: unknown,
  newValue: unknown,
): string {
  const digest = shortHash({
    oldValue,
    newValue,
    previousVersion: previousVersion(previous),
  });
  return `listing:${previous.id}:${changeType}:${digest}`;
}

function priceIdempotencyKey(previous: MonitoringListingSnapshot, priceCents: number): string {
  const digest = shortHash({
    priceCents,
    previousPriceCents: previous.currentPriceCents,
    previousVersion: previousVersion(previous),
  });
  return `listing:${previous.id}:price:${priceCents}:${digest}`;
}

function eventFor(
  previous: MonitoringListingSnapshot,
  changeType: string,
  oldValue: unknown,
  newValue: unknown,
): PlannedChangeEvent {
  return {
    changeType,
    oldValue,
    newValue,
    idempotencyKey: changeIdempotencyKey(previous, changeType, oldValue, newValue),
  };
}

function locationOf(
  value: Pick<
    MonitoringListingSnapshot,
    "city" | "state" | "postalCode" | "latitude" | "longitude"
  >,
) {
  return {
    city: value.city,
    state: value.state,
    postalCode: value.postalCode,
    latitude: value.latitude,
    longitude: value.longitude,
  };
}

function normalizedLocation(listing: NormalizedListing) {
  return {
    city: listing.location?.city ?? null,
    state: listing.location?.state ?? null,
    postalCode: listing.location?.postalCode ?? null,
    latitude: listing.location?.latitude ?? null,
    longitude: listing.location?.longitude ?? null,
  };
}

function explicitSignalFromListingStatus(status: string): ExplicitUnavailableSignal | null {
  if (status === "unavailable" || status === "removed" || status === "sold") return status;
  return null;
}

function nextActiveStatus(
  previousStatus: StoredListingStatus,
  listingStatus: string,
): StoredListingStatus {
  if (listingStatus === "active" || listingStatus === "pending") return "active";
  // An unknown status is not an explicit availability signal; preserve what we knew.
  return previousStatus;
}

/**
 * Plan persistence and change events for one successful listing detail lookup.
 * Pure function: no network, clock, or database access.
 */
export function planFoundListingRefresh(
  previous: MonitoringSnapshot,
  listing: NormalizedListing,
  options: FoundRefreshOptions,
): RefreshPlan {
  const explicitSignal = explicitSignalFromListingStatus(listing.listingStatus);
  if (explicitSignal !== null) {
    return planExplicitUnavailableRefresh(previous, explicitSignal, options.checkedAt);
  }

  const oldListing = previous.listing;
  const oldVehicle = previous.vehicle;
  const events: PlannedChangeEvent[] = [];
  const oldPrice = oldListing.currentPriceCents;
  const newPrice = listing.price;

  let currentPrice = oldPrice;
  let previousPrice = oldListing.previousPriceCents;

  if (newPrice !== oldPrice) {
    if (newPrice === null) {
      events.push(eventFor(oldListing, "price_removed", oldPrice, null));
      currentPrice = null;
      previousPrice = oldPrice ?? oldListing.previousPriceCents;
    } else if (oldPrice === null) {
      events.push(eventFor(oldListing, "price_added", null, newPrice));
      currentPrice = newPrice;
      previousPrice = listing.previousPrice ?? oldListing.previousPriceCents;
    } else {
      const changeType = newPrice < oldPrice ? "price_decreased" : "price_increased";
      events.push(eventFor(oldListing, changeType, oldPrice, newPrice));
      currentPrice = newPrice;
      previousPrice = oldPrice;
    }
  } else if (newPrice === null) {
    currentPrice = null;
  }

  const oldLocation = locationOf(oldListing);
  const newLocation = normalizedLocation(listing);
  if (stableValue(oldLocation) !== stableValue(newLocation)) {
    events.push(eventFor(oldListing, "location_changed", oldLocation, newLocation));
  }

  const simpleListingFields: ReadonlyArray<{
    field: "mileage" | "condition" | "seller" | "listingUrl";
    changeType: string;
    oldValue: unknown;
    newValue: unknown;
  }> = [
    {
      field: "mileage",
      changeType: "mileage_changed",
      oldValue: oldListing.mileage,
      newValue: listing.mileage,
    },
    {
      field: "condition",
      changeType: "condition_changed",
      oldValue: oldListing.condition,
      newValue: listing.condition,
    },
    {
      field: "seller",
      changeType: "seller_changed",
      oldValue: oldListing.seller,
      newValue: listing.sellerName,
    },
    {
      field: "listingUrl",
      changeType: "listing_url_changed",
      oldValue: oldListing.listingUrl,
      newValue: listing.listingUrl,
    },
  ];
  for (const candidate of simpleListingFields) {
    if (candidate.oldValue !== candidate.newValue) {
      events.push(
        eventFor(oldListing, candidate.changeType, candidate.oldValue, candidate.newValue),
      );
    }
  }

  const vehicleFields: ReadonlyArray<{
    field: keyof VehicleUpdateValues;
    changeType: string;
  }> = [
    { field: "year", changeType: "year_changed" },
    { field: "make", changeType: "make_changed" },
    { field: "model", changeType: "model_changed" },
    { field: "trim", changeType: "trim_changed" },
    { field: "bodyStyle", changeType: "body_style_changed" },
    { field: "transmission", changeType: "transmission_changed" },
    { field: "drivetrain", changeType: "drivetrain_changed" },
    { field: "fuelType", changeType: "fuel_type_changed" },
    { field: "engine", changeType: "engine_changed" },
    { field: "exteriorColor", changeType: "exterior_color_changed" },
    { field: "interiorColor", changeType: "interior_color_changed" },
  ];
  for (const candidate of vehicleFields) {
    const oldValue = oldVehicle[candidate.field];
    const newValue = listing[candidate.field];
    if (oldValue !== newValue) {
      events.push(eventFor(oldListing, candidate.changeType, oldValue, newValue));
    }
  }

  const status = nextActiveStatus(oldListing.status, listing.listingStatus);
  if (status !== oldListing.status && status === "active") {
    const changeType = STATUS_EVENT_BY_STATUS.active ?? "listing_available";
    events.push(
      eventFor(oldListing, changeType, { status: oldListing.status }, { status: "active" }),
    );
  }

  const vehicleChanged = vehicleFields.some(
    (candidate) => oldVehicle[candidate.field] !== listing[candidate.field],
  );
  const imagesChanged =
    stableValue(oldListing.images ?? null) !== stableValue([...listing.imageUrls]);
  const listingDataChanged = events.length > 0 || vehicleChanged || imagesChanged;

  let priceObservation: PlannedPriceObservation | null = null;
  if (newPrice !== null && (newPrice !== oldPrice || !options.hasPriceHistory)) {
    priceObservation = {
      priceCents: newPrice,
      observedAt: options.checkedAt,
      idempotencyKey: priceIdempotencyKey(oldListing, newPrice),
    };
  }

  const listingUpdate: ListingUpdateValues = {
    currentPriceCents: currentPrice,
    previousPriceCents: previousPrice,
    mileage: listing.mileage,
    condition: listing.condition,
    seller: listing.sellerName,
    ...newLocation,
    listingUrl: listing.listingUrl,
    images: [...listing.imageUrls],
    status,
    ...(listingDataChanged ? { lastUpdatedAt: options.checkedAt } : {}),
  };

  const vehicleUpdate: VehicleUpdateValues | null = vehicleChanged
    ? {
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
      }
    : null;

  return {
    outcome: events.length > 0 ? "changed" : "unchanged",
    listingUpdate,
    vehicleUpdate,
    priceObservation,
    events,
  };
}

/**
 * Plan persistence for an explicit provider unavailability/removal signal. This is
 * the only path that may change a listing status to unavailable/removed/sold.
 */
export function planExplicitUnavailableRefresh(
  previous: MonitoringSnapshot,
  signal: ExplicitUnavailableSignal,
  checkedAt: string,
): RefreshPlan {
  const oldListing = previous.listing;
  const targetStatus = EXPLICIT_STATUS_BY_SIGNAL[signal];
  const events: PlannedChangeEvent[] = [];
  const statusChanged = oldListing.status !== targetStatus;

  if (statusChanged) {
    const changeType = STATUS_EVENT_BY_STATUS[targetStatus] ?? "listing_unavailable";
    events.push(
      eventFor(oldListing, changeType, { status: oldListing.status }, { status: targetStatus }),
    );
  }

  return {
    outcome: "explicitly_unavailable",
    listingUpdate: {
      status: targetStatus,
      ...(statusChanged ? { lastUpdatedAt: checkedAt } : {}),
    },
    vehicleUpdate: null,
    priceObservation: null,
    events,
  };
}

/** Plan persistence for a failed provider check: never touches availability/fields. */
export function planFailedRefresh(_previous: MonitoringSnapshot, _checkedAt: string): RefreshPlan {
  return {
    outcome: "unchanged",
    listingUpdate: {},
    vehicleUpdate: null,
    priceObservation: null,
    events: [],
  };
}

export interface RetryBackoffOptions {
  baseDelayMs: number;
  maxDelayMs: number;
  /** Injectable random source returning [0, 1); defaults to Math.random. */
  random?: () => number;
}

/**
 * Exponential backoff with jitter for retry attempt `attempt` (1-based). Returns 0
 * when the base delay is 0 (useful in tests).
 */
export function computeRetryBackoffMs(attempt: number, options: RetryBackoffOptions): number {
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new RangeError("attempt must be a positive integer");
  }
  if (options.baseDelayMs <= 0) return 0;
  const random = options.random ?? Math.random;
  const exponent = Math.min(attempt - 1, 30);
  const raw = Math.min(options.baseDelayMs * 2 ** exponent, options.maxDelayMs);
  const jittered = raw * (0.5 + random() * 0.5);
  return Math.max(0, Math.min(Math.round(jittered), options.maxDelayMs));
}

export function retryDelayForError(
  attempt: number,
  retryAfterSeconds: number | null,
  options: RetryBackoffOptions,
): number {
  const backoff = computeRetryBackoffMs(attempt, options);
  if (retryAfterSeconds === null) return backoff;
  const hinted = Math.max(0, Math.ceil(retryAfterSeconds * 1000));
  return Math.max(backoff, hinted);
}
