/**
 * DB-local value types and enums. These intentionally do not import from
 * `@cartracker/domain` so the database package can build independently; later
 * integration layers map normalized domain objects onto repository inputs.
 */

export const PROVIDER_ID_MAX_LENGTH = 64;
const PROVIDER_ID_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

/** Mirrors the domain provider ID rule: lowercase kebab-case, max 64 chars. */
export function isValidProviderId(value: string): boolean {
  return (
    value.length > 0 && value.length <= PROVIDER_ID_MAX_LENGTH && PROVIDER_ID_PATTERN.test(value)
  );
}

export function assertValidProviderId(value: string): void {
  if (!isValidProviderId(value)) {
    throw new RangeError(
      `Invalid provider ID ${JSON.stringify(value)}: expected lowercase kebab-case (max ${PROVIDER_ID_MAX_LENGTH} chars)`,
    );
  }
}

export type ProviderId = string;

export const LISTING_STATUSES = ["active", "unavailable", "sold", "removed"] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const TRACKING_STATUSES = [
  "Interested",
  "Contacted seller",
  "Scheduled test drive",
  "Test driven",
  "Under consideration",
  "Purchased",
  "Rejected",
] as const;
export type TrackingStatus = (typeof TRACKING_STATUSES)[number];

export const NOTIFICATION_CHANNELS = ["in_app", "email", "push"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];

export const NOTIFICATION_DELIVERY_STATES = ["pending", "delivered", "failed", "skipped"] as const;
export type NotificationDeliveryState = (typeof NOTIFICATION_DELIVERY_STATES)[number];

/** JSON-compatible object stored in sanitized metadata/attribute columns. */
export type JsonObject = Record<string, unknown>;

export type SavedSearchCriteria = JsonObject;
export type SettingsPreferences = JsonObject;
export type ListingAttributes = JsonObject;
export type ListingImages = string[];
