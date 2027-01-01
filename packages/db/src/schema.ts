import { sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import {
  check,
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import type {
  JsonObject,
  ListingAttributes,
  ListingImages,
  ListingStatus,
  NotificationChannel,
  NotificationDeliveryState,
  SavedSearchCriteria,
  SettingsPreferences,
  TrackingStatus,
} from "./types.js";

/**
 * SQLite schema for CarTracker.
 *
 * Data rules enforced here:
 * - No VIN column and no raw provider payload column exist anywhere.
 * - Unknown values are stored as NULL, never coerced to 0 or false.
 * - Money is integer USD cents; mileage is integer whole miles.
 * - Timestamps are ISO-8601 UTC strings.
 * - Foreign keys are declared with explicit delete behavior.
 */

const utcNowDefault = sql`(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`;

const timestampColumn = (name: string) => text(name).notNull().default(utcNowDefault);

export const providers = sqliteTable(
  "providers",
  {
    id: text("id").primaryKey(),
    displayName: text("display_name").notNull(),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    status: text("status"),
    metadata: text("metadata", { mode: "json" }).$type<JsonObject>(),
    createdAt: timestampColumn("created_at"),
    updatedAt: timestampColumn("updated_at"),
  },
  (table) => [
    check(
      "providers_id_format",
      sql`length(${table.id}) BETWEEN 1 AND 64 AND ${table.id} GLOB '[a-z0-9]*' AND ${table.id} NOT GLOB '*[^a-z0-9-]*'`,
    ),
  ],
);

export const vehicles = sqliteTable(
  "vehicles",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    year: integer("year"),
    make: text("make"),
    model: text("model"),
    trim: text("trim"),
    bodyStyle: text("body_style"),
    transmission: text("transmission"),
    drivetrain: text("drivetrain"),
    fuelType: text("fuel_type"),
    engine: text("engine"),
    exteriorColor: text("exterior_color"),
    interiorColor: text("interior_color"),
    createdAt: timestampColumn("created_at"),
    updatedAt: timestampColumn("updated_at"),
  },
  (table) => [
    index("vehicles_make_model_year_idx").on(table.make, table.model, table.year),
    index("vehicles_year_idx").on(table.year),
    index("vehicles_model_idx").on(table.model),
    index("vehicles_body_style_idx").on(table.bodyStyle),
    index("vehicles_transmission_idx").on(table.transmission),
    index("vehicles_drivetrain_idx").on(table.drivetrain),
    index("vehicles_fuel_type_idx").on(table.fuelType),
    index("vehicles_exterior_color_idx").on(table.exteriorColor),
    index("vehicles_interior_color_idx").on(table.interiorColor),
  ],
);

export const listings = sqliteTable(
  "listings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    providerId: text("provider_id")
      .notNull()
      .references(() => providers.id, { onDelete: "restrict", onUpdate: "cascade" }),
    providerListingId: text("provider_listing_id").notNull(),
    vehicleId: integer("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "restrict", onUpdate: "cascade" }),
    currentPriceCents: integer("current_price_cents"),
    previousPriceCents: integer("previous_price_cents"),
    mileage: integer("mileage"),
    condition: text("condition"),
    seller: text("seller"),
    city: text("city"),
    state: text("state"),
    postalCode: text("postal_code"),
    latitude: real("latitude"),
    longitude: real("longitude"),
    listingUrl: text("listing_url"),
    images: text("images", { mode: "json" }).$type<ListingImages>(),
    attributes: text("attributes", { mode: "json" }).$type<ListingAttributes>(),
    status: text("status").$type<ListingStatus>(),
    firstObservedAt: timestampColumn("first_observed_at"),
    lastUpdatedAt: timestampColumn("last_updated_at"),
    lastCheckedAt: text("last_checked_at"),
    lastCheckOutcome: text("last_check_outcome"),
  },
  (table) => [
    uniqueIndex("listings_provider_listing_unique").on(table.providerId, table.providerListingId),
    index("listings_vehicle_id_idx").on(table.vehicleId),
    index("listings_provider_status_idx").on(table.providerId, table.status),
    index("listings_status_idx").on(table.status),
    index("listings_price_idx").on(table.currentPriceCents),
    index("listings_mileage_idx").on(table.mileage),
    index("listings_condition_idx").on(table.condition),
    index("listings_state_city_idx").on(table.state, table.city),
    index("listings_coordinates_idx").on(table.latitude, table.longitude),
    index("listings_status_last_checked_idx").on(table.status, table.lastCheckedAt),
    index("listings_last_checked_idx").on(table.lastCheckedAt),
    index("listings_first_observed_idx").on(table.firstObservedAt),
    index("listings_last_updated_idx").on(table.lastUpdatedAt),
    check(
      "listings_price_nonnegative",
      sql`(${table.currentPriceCents} IS NULL OR ${table.currentPriceCents} >= 0) AND (${table.previousPriceCents} IS NULL OR ${table.previousPriceCents} >= 0)`,
    ),
    check("listings_mileage_nonnegative", sql`${table.mileage} IS NULL OR ${table.mileage} >= 0`),
    check(
      "listings_coordinates_valid",
      sql`(${table.latitude} IS NULL OR (${table.latitude} >= -90 AND ${table.latitude} <= 90)) AND (${table.longitude} IS NULL OR (${table.longitude} >= -180 AND ${table.longitude} <= 180))`,
    ),
    check(
      "listings_status_valid",
      sql`${table.status} IS NULL OR ${table.status} IN ('active', 'unavailable', 'sold', 'removed')`,
    ),
    check(
      "listings_last_check_outcome_valid",
      sql`${table.lastCheckOutcome} IS NULL OR ${table.lastCheckOutcome} IN ('unchanged', 'changed', 'explicitly_unavailable', 'fetch_error', 'rate_limited', 'auth_failure', 'provider_outage', 'malformed_response')`,
    ),
  ],
);

export const recentlyViewedListings = sqliteTable(
  "recently_viewed_listings",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    listingId: integer("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade", onUpdate: "cascade" }),
    viewedAt: text("viewed_at").notNull(),
  },
  (table) => [
    uniqueIndex("recently_viewed_listings_listing_id_unique").on(table.listingId),
    index("recently_viewed_listings_viewed_at_idx").on(table.viewedAt),
  ],
);

export const listingPriceHistory = sqliteTable(
  "listing_price_history",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    listingId: integer("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade", onUpdate: "cascade" }),
    priceCents: integer("price_cents").notNull(),
    observedAt: text("observed_at").notNull(),
    idempotencyKey: text("idempotency_key"),
  },
  (table) => [
    uniqueIndex("listing_price_history_idempotency_key_unique").on(table.idempotencyKey),
    index("listing_price_history_listing_observed_idx").on(table.listingId, table.observedAt),
    check("listing_price_history_price_nonnegative", sql`${table.priceCents} >= 0`),
  ],
);

export const listingChangeEvents = sqliteTable(
  "listing_change_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    listingId: integer("listing_id")
      .notNull()
      .references(() => listings.id, { onDelete: "cascade", onUpdate: "cascade" }),
    changeType: text("change_type").notNull(),
    oldValue: text("old_value", { mode: "json" }).$type<unknown>(),
    newValue: text("new_value", { mode: "json" }).$type<unknown>(),
    detectedAt: text("detected_at").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
  },
  (table) => [
    uniqueIndex("listing_change_events_idempotency_key_unique").on(table.idempotencyKey),
    index("listing_change_events_listing_detected_idx").on(table.listingId, table.detectedAt),
  ],
);

export const trackedVehicles = sqliteTable(
  "tracked_vehicles",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    vehicleId: integer("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "cascade", onUpdate: "cascade" }),
    listingId: integer("listing_id").references(() => listings.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    notes: text("notes"),
    status: text("status").$type<TrackingStatus>().notNull().default("Interested"),
    createdAt: timestampColumn("created_at"),
    updatedAt: timestampColumn("updated_at"),
  },
  (table) => [
    index("tracked_vehicles_vehicle_id_idx").on(table.vehicleId),
    index("tracked_vehicles_listing_id_idx").on(table.listingId),
    index("tracked_vehicles_status_idx").on(table.status),
    index("tracked_vehicles_created_at_idx").on(table.createdAt),
    check(
      "tracked_vehicles_status_valid",
      sql`${table.status} IN ('Interested', 'Contacted seller', 'Scheduled test drive', 'Test driven', 'Under consideration', 'Purchased', 'Rejected')`,
    ),
  ],
);

export const savedSearches = sqliteTable("saved_searches", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  criteria: text("criteria", { mode: "json" }).$type<SavedSearchCriteria>().notNull(),
  createdAt: timestampColumn("created_at"),
  updatedAt: timestampColumn("updated_at"),
});

export const notifications = sqliteTable(
  "notifications",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    type: text("type").notNull(),
    channel: text("channel").$type<NotificationChannel>().notNull().default("in_app"),
    payload: text("payload", { mode: "json" }).$type<JsonObject>(),
    listingId: integer("listing_id").references(() => listings.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    changeEventId: integer("change_event_id").references(() => listingChangeEvents.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    savedSearchId: integer("saved_search_id").references(() => savedSearches.id, {
      onDelete: "set null",
      onUpdate: "cascade",
    }),
    readAt: text("read_at"),
    deliveryState: text("delivery_state")
      .$type<NotificationDeliveryState>()
      .notNull()
      .default("pending"),
    deliveredAt: text("delivered_at"),
    idempotencyKey: text("idempotency_key"),
    deliveryAttempts: integer("delivery_attempts").notNull().default(0),
    lastDeliveryError: text("last_delivery_error"),
    createdAt: timestampColumn("created_at"),
    updatedAt: timestampColumn("updated_at"),
  },
  (table) => [
    uniqueIndex("notifications_idempotency_key_unique").on(table.idempotencyKey),
    index("notifications_read_created_idx").on(table.readAt, table.createdAt),
    index("notifications_created_at_idx").on(table.createdAt),
    index("notifications_delivery_state_idx").on(table.deliveryState),
    index("notifications_listing_id_idx").on(table.listingId),
    index("notifications_change_event_id_idx").on(table.changeEventId),
    index("notifications_saved_search_id_idx").on(table.savedSearchId),
    check("notifications_channel_valid", sql`${table.channel} IN ('in_app', 'email', 'push')`),
    check(
      "notifications_delivery_state_valid",
      sql`${table.deliveryState} IN ('pending', 'delivered', 'failed', 'skipped')`,
    ),
  ],
);

export const settings = sqliteTable(
  "settings",
  {
    id: integer("id").primaryKey(),
    preferences: text("preferences", { mode: "json" }).$type<SettingsPreferences>().notNull(),
    createdAt: timestampColumn("created_at"),
    updatedAt: timestampColumn("updated_at"),
  },
  (table) => [check("settings_single_row", sql`${table.id} = 1`)],
);

export const schema = {
  providers,
  vehicles,
  listings,
  recentlyViewedListings,
  listingPriceHistory,
  listingChangeEvents,
  trackedVehicles,
  savedSearches,
  notifications,
  settings,
};

export type CarTrackerDatabase = BetterSQLite3Database<typeof schema>;

export type ProviderRow = typeof providers.$inferSelect;
export type VehicleRow = typeof vehicles.$inferSelect;
export type ListingRow = typeof listings.$inferSelect;
export type RecentlyViewedListingRow = typeof recentlyViewedListings.$inferSelect;
export type ListingPriceHistoryRow = typeof listingPriceHistory.$inferSelect;
export type ListingChangeEventRow = typeof listingChangeEvents.$inferSelect;
export type TrackedVehicleRow = typeof trackedVehicles.$inferSelect;
export type SavedSearchRow = typeof savedSearches.$inferSelect;
export type NotificationRow = typeof notifications.$inferSelect;
export type SettingsRow = typeof settings.$inferSelect;
