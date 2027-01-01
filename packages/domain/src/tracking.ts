import { z } from "zod";
import {
  bodyStyleSchema,
  conditionSchema,
  drivetrainSchema,
  fuelTypeSchema,
  transmissionSchema,
} from "./enums.js";
import { normalizedListingSchema } from "./listing.js";
import {
  entityIdSchema,
  httpUrlSchema,
  mileageSchema,
  nullableMakeSchema,
  nullableModelSchema,
  priceCentsSchema,
  sellerNameSchema,
  trimSchema,
  usPostalCodeSchema,
  usStateSchema,
  utcDateTimeSchema,
  engineSchema,
  exteriorColorSchema,
  interiorColorSchema,
  vehicleYearSchema,
} from "./primitives.js";
import { providerIdSchema, providerListingIdSchema } from "./provider.js";

/** Tracking statuses accepted by the local single-user tracker (matches DB CHECK). */
export const TRACKING_STATUS_VALUES = [
  "Interested",
  "Contacted seller",
  "Scheduled test drive",
  "Test driven",
  "Under consideration",
  "Purchased",
  "Rejected",
] as const;

export const trackingStatusSchema = z.enum(TRACKING_STATUS_VALUES);
export type TrackingStatus = z.infer<typeof trackingStatusSchema>;

export const TRACKING_NOTES_MAX_LENGTH = 2000;

/** Personal notes are trimmed; blank input is stored as `null` rather than `""`. */
export const trackingNotesSchema = z.preprocess((input: unknown) => {
  if (input === null) return null;
  if (typeof input !== "string") return input;
  const trimmed = input.trim();
  return trimmed.length === 0 ? null : trimmed;
}, z.string().max(TRACKING_NOTES_MAX_LENGTH).nullable());

export const createTrackedVehicleRequestSchema = z
  .object({
    providerId: providerIdSchema,
    providerListingId: providerListingIdSchema,
    notes: trackingNotesSchema.optional(),
    status: trackingStatusSchema.optional(),
  })
  .strict();
export type CreateTrackedVehicleRequest = z.infer<typeof createTrackedVehicleRequestSchema>;

export const updateTrackedVehicleRequestSchema = z
  .object({
    notes: trackingNotesSchema.optional(),
    status: trackingStatusSchema.optional(),
  })
  .strict()
  .refine((value) => value.notes !== undefined || value.status !== undefined, {
    message: "At least one of notes or status must be provided",
    path: ["notes"],
  });
export type UpdateTrackedVehicleRequest = z.infer<typeof updateTrackedVehicleRequestSchema>;

export const STORED_LISTING_STATUS_VALUES = ["active", "unavailable", "sold", "removed"] as const;
export const storedListingStatusSchema = z.enum(STORED_LISTING_STATUS_VALUES);
export type StoredListingStatus = z.infer<typeof storedListingStatusSchema>;

export const LAST_CHECK_OUTCOME_VALUES = [
  "unchanged",
  "changed",
  "explicitly_unavailable",
  "fetch_error",
  "rate_limited",
  "auth_failure",
  "provider_outage",
  "malformed_response",
] as const;
export const lastCheckOutcomeSchema = z.enum(LAST_CHECK_OUTCOME_VALUES).nullable();
export type LastCheckOutcome = z.infer<typeof lastCheckOutcomeSchema>;

export const TRACKING_CHANGE_EVENT_TYPES = [
  "price_decreased",
  "price_increased",
  "price_added",
  "price_removed",
  "listing_unavailable",
  "listing_removed",
  "listing_sold",
  "listing_available",
] as const;
export const AVAILABILITY_CHANGE_EVENT_TYPES = [
  "listing_unavailable",
  "listing_removed",
  "listing_sold",
  "listing_available",
] as const;
export const availabilityChangeEventTypeSchema = z.enum(AVAILABILITY_CHANGE_EVENT_TYPES);

export const trackedVehicleSpecSchema = z.object({
  id: entityIdSchema,
  year: vehicleYearSchema.nullable(),
  make: nullableMakeSchema,
  model: nullableModelSchema,
  trim: trimSchema,
  bodyStyle: bodyStyleSchema.nullable(),
  transmission: transmissionSchema.nullable(),
  drivetrain: drivetrainSchema.nullable(),
  fuelType: fuelTypeSchema.nullable(),
  engine: engineSchema,
  exteriorColor: exteriorColorSchema,
  interiorColor: interiorColorSchema,
  createdAt: utcDateTimeSchema,
  updatedAt: utcDateTimeSchema,
});
export type TrackedVehicleSpec = z.infer<typeof trackedVehicleSpecSchema>;

export const trackedListingSchema = z.object({
  id: entityIdSchema,
  providerId: providerIdSchema,
  providerListingId: providerListingIdSchema,
  currentPriceCents: priceCentsSchema.nullable(),
  previousPriceCents: priceCentsSchema.nullable(),
  mileage: mileageSchema.nullable(),
  condition: conditionSchema.nullable(),
  seller: sellerNameSchema,
  city: z.string().trim().min(1).max(100).nullable(),
  state: usStateSchema.nullable(),
  postalCode: usPostalCodeSchema.nullable(),
  listingUrl: httpUrlSchema.nullable(),
  imageUrls: z.array(httpUrlSchema),
  status: storedListingStatusSchema.nullable(),
  firstObservedAt: utcDateTimeSchema,
  lastUpdatedAt: utcDateTimeSchema,
  lastCheckedAt: utcDateTimeSchema.nullable(),
  lastCheckOutcome: lastCheckOutcomeSchema,
});
export type TrackedListing = z.infer<typeof trackedListingSchema>;

export const trackedVehicleSchema = z.object({
  id: entityIdSchema,
  vehicleId: entityIdSchema,
  listingId: entityIdSchema.nullable(),
  notes: z.string().nullable(),
  status: trackingStatusSchema,
  createdAt: utcDateTimeSchema,
  updatedAt: utcDateTimeSchema,
  vehicle: trackedVehicleSpecSchema,
  listing: trackedListingSchema.nullable(),
});
export type TrackedVehicle = z.infer<typeof trackedVehicleSchema>;

export const trackedListResponseSchema = z.object({
  tracked: z.array(trackedVehicleSchema),
});
export type TrackedListResponse = z.infer<typeof trackedListResponseSchema>;

export const trackedVehicleResponseSchema = z.object({
  tracked: trackedVehicleSchema,
});
export type TrackedVehicleResponse = z.infer<typeof trackedVehicleResponseSchema>;

export const priceHistoryEntrySchema = z.object({
  id: entityIdSchema,
  priceCents: priceCentsSchema,
  observedAt: utcDateTimeSchema,
});
export type PriceHistoryEntry = z.infer<typeof priceHistoryEntrySchema>;

export const changeEventEntrySchema = z.object({
  id: entityIdSchema,
  changeType: z.string(),
  oldValue: z.unknown(),
  newValue: z.unknown(),
  detectedAt: utcDateTimeSchema,
});
export type ChangeEventEntry = z.infer<typeof changeEventEntrySchema>;

export const trackedHistoryResponseSchema = z.object({
  tracked: trackedVehicleSchema,
  priceHistory: z.array(priceHistoryEntrySchema),
  changeEvents: z.array(changeEventEntrySchema),
});
export type TrackedHistoryResponse = z.infer<typeof trackedHistoryResponseSchema>;

export const COMPARISON_FORMATS = ["price", "mileage", "year", "text", "status"] as const;
export const comparisonFormatSchema = z.enum(COMPARISON_FORMATS);
export type ComparisonFormat = z.infer<typeof comparisonFormatSchema>;

export const comparisonRowSchema = z.object({
  key: z.string(),
  label: z.string(),
  format: comparisonFormatSchema,
  values: z.array(z.union([z.string(), z.number(), z.null()])),
});
export type ComparisonRow = z.infer<typeof comparisonRowSchema>;

export const compareTrackedResponseSchema = z.object({
  items: z.array(trackedVehicleSchema).min(2),
  rows: z.array(comparisonRowSchema),
});
export type CompareTrackedResponse = z.infer<typeof compareTrackedResponseSchema>;

export const recordRecentlyViewedRequestSchema = z
  .object({
    listing: normalizedListingSchema.strict(),
  })
  .strict();
export type RecordRecentlyViewedRequest = z.infer<typeof recordRecentlyViewedRequestSchema>;

export const recentlyViewedItemSchema = z.object({
  id: entityIdSchema,
  viewedAt: utcDateTimeSchema,
  listing: trackedListingSchema,
  vehicle: trackedVehicleSpecSchema,
});
export type RecentlyViewedItem = z.infer<typeof recentlyViewedItemSchema>;

export const recentlyViewedResponseSchema = z.object({
  items: z.array(recentlyViewedItemSchema),
});
export type RecentlyViewedResponse = z.infer<typeof recentlyViewedResponseSchema>;

export const recordRecentlyViewedResponseSchema = z.object({
  viewed: recentlyViewedItemSchema,
});
export type RecordRecentlyViewedResponse = z.infer<typeof recordRecentlyViewedResponseSchema>;

export const dashboardSummarySchema = z.object({
  trackedCount: z.number().int().min(0),
});
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;

export const recentlyAddedListingSchema = z.object({
  listing: trackedListingSchema,
  vehicle: trackedVehicleSpecSchema,
});
export type RecentlyAddedListing = z.infer<typeof recentlyAddedListingSchema>;

export const dashboardPriceReductionSchema = z.object({
  id: entityIdSchema,
  listingId: entityIdSchema,
  detectedAt: utcDateTimeSchema,
  oldValueCents: priceCentsSchema.nullable(),
  newValueCents: priceCentsSchema.nullable(),
  listing: trackedListingSchema.nullable(),
  vehicle: trackedVehicleSpecSchema.nullable(),
});
export type DashboardPriceReduction = z.infer<typeof dashboardPriceReductionSchema>;

export const dashboardAvailabilityChangeSchema = z.object({
  id: entityIdSchema,
  listingId: entityIdSchema,
  changeType: availabilityChangeEventTypeSchema,
  detectedAt: utcDateTimeSchema,
  listing: trackedListingSchema.nullable(),
  vehicle: trackedVehicleSpecSchema.nullable(),
});
export type DashboardAvailabilityChange = z.infer<typeof dashboardAvailabilityChangeSchema>;

export const dashboardSavedSearchSchema = z.object({
  id: entityIdSchema,
  name: z.string(),
  criteria: z.record(z.string(), z.unknown()),
  createdAt: utcDateTimeSchema,
  updatedAt: utcDateTimeSchema,
});
export type DashboardSavedSearch = z.infer<typeof dashboardSavedSearchSchema>;

export const dashboardNotificationSchema = z.object({
  id: entityIdSchema,
  type: z.string(),
  channel: z.enum(["in_app", "email", "push"]),
  payload: z.record(z.string(), z.unknown()).nullable(),
  listingId: entityIdSchema.nullable(),
  changeEventId: entityIdSchema.nullable(),
  savedSearchId: entityIdSchema.nullable(),
  readAt: utcDateTimeSchema.nullable(),
  deliveryState: z.enum(["pending", "delivered", "failed", "skipped"]),
  deliveredAt: utcDateTimeSchema.nullable(),
  createdAt: utcDateTimeSchema,
  updatedAt: utcDateTimeSchema,
});
export type DashboardNotification = z.infer<typeof dashboardNotificationSchema>;

export const dashboardResponseSchema = z.object({
  summary: dashboardSummarySchema,
  recentlyViewed: z.array(recentlyViewedItemSchema),
  recentlyAddedListings: z.array(recentlyAddedListingSchema),
  priceReductions: z.array(dashboardPriceReductionSchema),
  availabilityChanges: z.array(dashboardAvailabilityChangeSchema),
  savedSearches: z.array(dashboardSavedSearchSchema),
  recentNotifications: z.array(dashboardNotificationSchema),
});
export type DashboardResponse = z.infer<typeof dashboardResponseSchema>;
