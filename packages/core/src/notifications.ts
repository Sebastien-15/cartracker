import {
  type NormalizedListing,
  type NotificationChannel,
  type NotificationDeliveryState,
  type NotificationPreferences,
  type NotificationType,
  type SavedSearch,
  type SearchFilters,
  notificationPreferencesSchema,
  searchFiltersSchema,
  searchQuerySchema,
} from "@cartracker/domain";
import { haversineMiles, resolveSearchLocation } from "./geo.js";
import { type SearchCoordinator, filterListings } from "./search.js";

export interface PlannedNotification {
  type: NotificationType;
  channel: NotificationChannel;
  payload: Record<string, unknown>;
  listingId: number;
  changeEventId: number | null;
  savedSearchId: number | null;
  deliveryState: NotificationDeliveryState;
  deliveredAt: string | null;
  idempotencyKey: string;
}

export interface ChangeEventLike {
  id: number;
  listingId: number;
  changeType: string;
  oldValue: unknown;
  newValue: unknown;
}

export interface ListingAttribution {
  providerId: string;
  providerListingId: string;
}

export interface VehicleLabelParts {
  year: number | null;
  make: string | null;
  model: string | null;
  trim: string | null;
}

/** Human-readable vehicle label safe to store in notification payloads (never a VIN). */
export function vehicleLabelFromParts(vehicle: VehicleLabelParts): string | null {
  const parts = [
    vehicle.year === null ? null : String(vehicle.year),
    vehicle.make,
    vehicle.model,
    vehicle.trim,
  ].filter((part): part is string => part !== null && part.trim().length > 0);
  return parts.length > 0 ? parts.join(" ") : null;
}

/** Map stored change-event types to notification event categories. */
export function notificationTypeForChangeType(changeType: string): NotificationType {
  switch (changeType) {
    case "price_decreased":
      return "price_decreased";
    case "price_increased":
      return "price_increased";
    case "listing_unavailable":
    case "listing_removed":
    case "listing_sold":
      return "listing_unavailable";
    default:
      return "tracked_listing_changed";
  }
}

export function isNotificationEventEnabled(
  preferences: NotificationPreferences,
  type: NotificationType,
): boolean {
  return preferences.events[type];
}

/** Channels enabled by preferences; email additionally requires a valid address. */
export function enabledNotificationChannels(
  preferences: NotificationPreferences,
): NotificationChannel[] {
  const channels: NotificationChannel[] = [];
  if (preferences.channels.in_app) channels.push("in_app");
  if (preferences.channels.email && preferences.emailAddress !== null) channels.push("email");
  return channels;
}

function plannedForChannels(options: {
  type: NotificationType;
  payload: Record<string, unknown>;
  listingId: number;
  changeEventId: number | null;
  savedSearchId: number | null;
  preferences: NotificationPreferences;
  now: string;
  idempotencyPrefix: string;
}): PlannedNotification[] {
  if (!isNotificationEventEnabled(options.preferences, options.type)) return [];
  return enabledNotificationChannels(options.preferences).map((channel) => {
    const inApp = channel === "in_app";
    return {
      type: options.type,
      channel,
      payload: options.payload,
      listingId: options.listingId,
      changeEventId: options.changeEventId,
      savedSearchId: options.savedSearchId,
      deliveryState: inApp ? "delivered" : "pending",
      deliveredAt: inApp ? options.now : null,
      idempotencyKey: `${options.idempotencyPrefix}:${channel}`,
    };
  });
}

/**
 * Plan notification rows for a confirmed listing change event. Idempotency keys are
 * derived from the change-event ID and channel so retries never duplicate alerts.
 */
export function planChangeEventNotifications(options: {
  event: ChangeEventLike;
  listing: ListingAttribution;
  vehicleLabel: string | null;
  preferences: NotificationPreferences;
  now: string;
}): PlannedNotification[] {
  const type = notificationTypeForChangeType(options.event.changeType);
  return plannedForChannels({
    type,
    payload: {
      listingId: options.event.listingId,
      providerId: options.listing.providerId,
      providerListingId: options.listing.providerListingId,
      changeType: options.event.changeType,
      vehicleLabel: options.vehicleLabel,
      oldValue: options.event.oldValue,
      newValue: options.event.newValue,
    },
    listingId: options.event.listingId,
    changeEventId: options.event.id,
    savedSearchId: null,
    preferences: options.preferences,
    now: options.now,
    idempotencyPrefix: `notification:change_event:${options.event.id}`,
  });
}

export interface SavedSearchListingSummary {
  id: number;
  providerId: string;
  providerListingId: string;
  year: number | null;
  make: string | null;
  model: string | null;
  trim: string | null;
  priceCents: number | null;
  mileage: number | null;
}

/**
 * Plan notification rows for a listing matching a saved search. Idempotency keys
 * include the saved search, listing, and channel so repeated checks stay silent.
 */
export function planSavedSearchMatchNotifications(options: {
  savedSearch: Pick<SavedSearch, "id" | "name">;
  listing: SavedSearchListingSummary;
  vehicleLabel: string | null;
  preferences: NotificationPreferences;
  now: string;
}): PlannedNotification[] {
  return plannedForChannels({
    type: "new_match",
    payload: {
      savedSearchId: options.savedSearch.id,
      savedSearchName: options.savedSearch.name,
      listingId: options.listing.id,
      providerId: options.listing.providerId,
      providerListingId: options.listing.providerListingId,
      vehicleLabel: options.vehicleLabel,
      priceCents: options.listing.priceCents,
      mileage: options.listing.mileage,
      year: options.listing.year,
      make: options.listing.make,
      model: options.listing.model,
      trim: options.listing.trim,
    },
    listingId: options.listing.id,
    changeEventId: null,
    savedSearchId: options.savedSearch.id,
    preferences: options.preferences,
    now: options.now,
    idempotencyPrefix: `notification:saved_search:${options.savedSearch.id}:listing:${options.listing.id}`,
  });
}

/**
 * Pure saved-search match test for one normalized listing. Uses the same filter
 * semantics as `GET /api/search` (case-insensitive partial text, inclusive ranges,
 * US radius with resolved distance).
 */
export function matchesSavedSearch(criteria: unknown, listing: NormalizedListing): boolean {
  const filters = parseSavedSearchCriteria(criteria);
  let distanceMiles: number | null = null;
  if (filters.location !== undefined) {
    const resolved = resolveSearchLocation(filters.location);
    const latitude = listing.location?.latitude ?? null;
    const longitude = listing.location?.longitude ?? null;
    if (latitude !== null && longitude !== null) {
      distanceMiles = haversineMiles(resolved.latitude, resolved.longitude, latitude, longitude);
    }
  }
  return filterListings([{ ...listing, distanceMiles }], filters).length > 0;
}

/**
 * Validate saved-search criteria through the shared filter schema, apply the default
 * radius, and verify that any supplied US location resolves. Throws `ZodError` for
 * schema violations and `SearchInputError` for unknown/ambiguous locations.
 */
export function parseSavedSearchCriteria(criteria: unknown): SearchFilters {
  const filters = searchFiltersSchema.parse(criteria as SearchFilters);
  if (filters.location !== undefined) resolveSearchLocation(filters.location);
  return filters;
}

const SAVED_SEARCH_PAGE_LIMIT = 100;
const SAVED_SEARCH_MAX_PAGES = 10;

/** Run one saved search against providers and return all matching normalized listings. */
export async function searchSavedSearchListings(
  coordinator: SearchCoordinator,
  criteria: unknown,
  maxPages: number = SAVED_SEARCH_MAX_PAGES,
): Promise<NormalizedListing[]> {
  const filters = parseSavedSearchCriteria(criteria);
  const collected: NormalizedListing[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= maxPages; page += 1) {
    const query = searchQuerySchema.parse({
      ...filters,
      sort: "date_listed_desc",
      page,
      limit: SAVED_SEARCH_PAGE_LIMIT,
    });
    const result = await coordinator.search(query);
    for (const listing of result.listings) {
      const key = `${listing.providerId}\u0000${listing.providerListingId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push(listing);
    }
    if (result.listings.length === 0 || page * SAVED_SEARCH_PAGE_LIMIT >= result.total) {
      break;
    }
  }
  return collected;
}

export interface SavedSearchCheckOptions {
  savedSearch: Pick<SavedSearch, "id" | "name"> & { criteria: unknown };
  coordinator: SearchCoordinator;
  preferences: NotificationPreferences;
  now: () => Date;
  /** Persist a normalized listing snapshot and return its internal listing ID. */
  persistListing: (listing: NormalizedListing) => { listingId: number };
  /** Insert a planned notification idempotently; return true only when newly inserted. */
  createNotification: (notification: PlannedNotification) => boolean;
  maxPages?: number;
}

export interface SavedSearchCheckOutcome {
  savedSearchId: number;
  savedSearchName: string;
  matchedListings: number;
  notificationsCreated: number;
}

/**
 * Evaluate one saved search against providers, persist matching listings, and create
 * idempotent notification rows. Provider failures inside the coordinator simply
 * return no listings for the failing provider; they never create removal alerts.
 */
export async function checkSavedSearchMatches(
  options: SavedSearchCheckOptions,
): Promise<SavedSearchCheckOutcome> {
  const listings = await searchSavedSearchListings(
    options.coordinator,
    options.savedSearch.criteria,
    options.maxPages,
  );
  let notificationsCreated = 0;
  const nowIso = options.now().toISOString();
  for (const listing of listings) {
    const { listingId } = options.persistListing(listing);
    const vehicleLabel = vehicleLabelFromParts({
      year: listing.year,
      make: listing.make,
      model: listing.model,
      trim: listing.trim,
    });
    const planned = planSavedSearchMatchNotifications({
      savedSearch: options.savedSearch,
      listing: {
        id: listingId,
        providerId: listing.providerId,
        providerListingId: listing.providerListingId,
        year: listing.year,
        make: listing.make,
        model: listing.model,
        trim: listing.trim,
        priceCents: listing.price,
        mileage: listing.mileage,
      },
      vehicleLabel,
      preferences: options.preferences,
      now: nowIso,
    });
    for (const notification of planned) {
      if (options.createNotification(notification)) notificationsCreated += 1;
    }
  }
  return {
    savedSearchId: options.savedSearch.id,
    savedSearchName: options.savedSearch.name,
    matchedListings: listings.length,
    notificationsCreated,
  };
}

export interface EmailMessage {
  notificationId: number;
  to: string;
  subject: string;
  text: string;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

const NOTIFICATION_LABELS: Record<string, string> = {
  price_decreased: "Price decreased",
  price_increased: "Price increased",
  listing_unavailable: "Listing became unavailable",
  new_match: "New saved-search match",
  tracked_listing_changed: "Tracked listing changed",
};

export function notificationTypeLabel(type: string): string {
  return NOTIFICATION_LABELS[type] ?? type;
}

function payloadString(payload: Record<string, unknown> | null, key: string): string | null {
  if (payload === null) return null;
  const value = payload[key];
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

/** Build a sanitized email message for a queued email notification. */
export function buildEmailMessage(options: {
  notification: {
    id: number;
    type: string;
    payload: Record<string, unknown> | null;
  };
  preferences: NotificationPreferences;
}): EmailMessage | null {
  const to = options.preferences.emailAddress;
  if (to === null) return null;
  const label = notificationTypeLabel(options.notification.type);
  const vehicle = payloadString(options.notification.payload, "vehicleLabel");
  const provider = payloadString(options.notification.payload, "providerId");
  const listing = payloadString(options.notification.payload, "providerListingId");
  const savedSearchName = payloadString(options.notification.payload, "savedSearchName");
  const details: string[] = [];
  if (vehicle !== null) details.push(`Vehicle: ${vehicle}`);
  if (savedSearchName !== null) details.push(`Saved search: ${savedSearchName}`);
  if (provider !== null && listing !== null) details.push(`Listing: ${provider}/${listing}`);
  return {
    notificationId: options.notification.id,
    to,
    subject: `CarTracker: ${label}${vehicle !== null ? ` — ${vehicle}` : ""}`,
    text: [label, ...details].join("\n"),
  };
}

export function parseStoredNotificationPreferences(input: unknown): NotificationPreferences {
  const parsed = notificationPreferencesSchema.safeParse(input);
  if (parsed.success) return parsed.data;
  return notificationPreferencesSchema.parse({
    events: {
      price_decreased: true,
      price_increased: true,
      listing_unavailable: true,
      new_match: true,
      tracked_listing_changed: true,
    },
    channels: { in_app: true, email: false },
    emailAddress: null,
  });
}
