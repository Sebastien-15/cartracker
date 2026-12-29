import { z } from "zod";
import { listingStatusSchema } from "./enums.js";
import {
  entityIdSchema,
  httpUrlSchema,
  mileageSchema,
  priceCentsSchema,
  sellerNameSchema,
  usLocationSchema,
  utcDateTimeSchema,
} from "./primitives.js";
import { providerIdSchema, providerListingIdSchema } from "./provider.js";
import { vehicleSpecFields } from "./vehicle.js";

const MAX_LISTING_IMAGES = 50;

/**
 * Data-source label for a normalized listing (for example the provider ID or a
 * feed/adapter label). `"unknown"` is used when an adapter does not supply one.
 */
export const dataSourceSchema = z.preprocess((input: unknown) => {
  if (input === null || input === undefined) return "unknown";
  if (typeof input === "string" && input.trim() === "") return "unknown";
  return input;
}, z.string().trim().min(1).max(100));

export type DataSource = z.infer<typeof dataSourceSchema>;

/**
 * Normalized listing shared by provider adapters, core, persistence, API, and UI.
 *
 * Conventions:
 * - Money is integer USD cents (`price`, `previousPrice`).
 * - Mileage is whole miles.
 * - Dates are timezone-aware ISO-8601 strings normalized to UTC.
 * - Missing/unknown values are `null` (or `[]` for images), never `0`, `""`, or
 *   `false`.
 * - Provider enum values are normalized to canonical values, with unexpected strings
 *   mapped to `"unknown"`.
 * - There is deliberately no VIN field here (see `transientVinSchema`).
 */
export const normalizedListingSchema = z.object({
  ...vehicleSpecFields,
  id: entityIdSchema.nullable().default(null),
  vehicleId: entityIdSchema.nullable().default(null),
  providerId: providerIdSchema,
  providerListingId: providerListingIdSchema,
  mileage: mileageSchema.nullable().default(null),
  price: priceCentsSchema.nullable().default(null),
  previousPrice: priceCentsSchema.nullable().default(null),
  sellerName: sellerNameSchema,
  location: usLocationSchema.nullable().default(null),
  listingUrl: httpUrlSchema,
  imageUrls: z.preprocess(
    (input: unknown) => (input === null || input === undefined ? [] : input),
    z.array(httpUrlSchema).max(MAX_LISTING_IMAGES),
  ),
  dateFirstObserved: utcDateTimeSchema,
  dateLastUpdated: utcDateTimeSchema,
  listingStatus: listingStatusSchema.default("unknown"),
  dataSource: dataSourceSchema,
});

export type NormalizedListing = z.infer<typeof normalizedListingSchema>;

/** Shorter aliases for the primary normalized listing contract. */
export const listingSchema = normalizedListingSchema;
export type Listing = NormalizedListing;
