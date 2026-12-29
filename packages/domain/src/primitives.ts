import { z } from "zod";

/** Minimum accepted vehicle model year for normalized and filter data. */
export const MIN_VEHICLE_YEAR = 1900;
/** Maximum accepted vehicle model year for normalized and filter data. */
export const MAX_VEHICLE_YEAR = 2100;

/** Maximum accepted integer value for money/mileage fields (safe JSON integer range). */
export const MAX_INTEGER_VALUE = Number.MAX_SAFE_INTEGER;

/**
 * Internal CarTracker numeric identifier (for example a SQLite row ID). Provider
 * listing identifiers are opaque strings and use `providerListingIdSchema` instead.
 */
export const entityIdSchema = z.number().int().positive();

export type EntityId = z.infer<typeof entityIdSchema>;

/**
 * Timezone-aware ISO-8601 timestamp. Offsets are accepted for tolerance and the
 * output is normalized to a canonical UTC ISO-8601 string ending in `Z`. Naive
 * (timezone-less) timestamps are rejected.
 */
export const utcDateTimeSchema = z.iso
  .datetime({ offset: true })
  .transform((value) => new Date(value).toISOString());

export type UtcDateTime = z.infer<typeof utcDateTimeSchema>;

/** HTTP(S) URL used for listing links and image URLs. */
export const httpUrlSchema = z.string().trim().pipe(z.httpUrl());

export type HttpUrl = z.infer<typeof httpUrlSchema>;

/**
 * Integer USD cents. `0` is a valid explicit price; unknown prices must be `null`,
 * never `0`.
 */
export const priceCentsSchema = z.number().int().min(0).max(MAX_INTEGER_VALUE);

export type PriceCents = z.infer<typeof priceCentsSchema>;

/**
 * Whole miles. `0` is a valid explicit mileage (for example a new vehicle); unknown
 * mileage must be `null`, never `0`.
 */
export const mileageSchema = z.number().int().min(0).max(MAX_INTEGER_VALUE);

export type Mileage = z.infer<typeof mileageSchema>;

/** Four-digit vehicle model year within the supported range. */
export const vehicleYearSchema = z.number().int().min(MIN_VEHICLE_YEAR).max(MAX_VEHICLE_YEAR);

export type VehicleYear = z.infer<typeof vehicleYearSchema>;

export const latitudeSchema = z.number().finite().min(-90).max(90);
export const longitudeSchema = z.number().finite().min(-180).max(180);

export type Latitude = z.infer<typeof latitudeSchema>;
export type Longitude = z.infer<typeof longitudeSchema>;

/**
 * USPS state/territory codes supported by the US-only market. Input is trimmed and
 * upper-cased before validation; invalid codes are rejected.
 */
export const US_STATE_CODES = [
  "AL",
  "AK",
  "AZ",
  "AR",
  "CA",
  "CO",
  "CT",
  "DE",
  "DC",
  "FL",
  "GA",
  "HI",
  "ID",
  "IL",
  "IN",
  "IA",
  "KS",
  "KY",
  "LA",
  "ME",
  "MD",
  "MA",
  "MI",
  "MN",
  "MS",
  "MO",
  "MT",
  "NE",
  "NV",
  "NH",
  "NJ",
  "NM",
  "NY",
  "NC",
  "ND",
  "OH",
  "OK",
  "OR",
  "PA",
  "RI",
  "SC",
  "SD",
  "TN",
  "TX",
  "UT",
  "VT",
  "VA",
  "WA",
  "WV",
  "WI",
  "WY",
] as const;

export const usStateSchema = z.string().trim().toUpperCase().pipe(z.enum(US_STATE_CODES));

export type UsStateCode = z.infer<typeof usStateSchema>;

/** US ZIP code, either 5 digits or ZIP+4. */
export const usPostalCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{5}(-\d{4})?$/, "Expected a US ZIP code (12345 or 12345-6789)");

export type UsPostalCode = z.infer<typeof usPostalCodeSchema>;

/** Alias kept for readability in ZIP-centric call sites. */
export const usZipCodeSchema = usPostalCodeSchema;
export type UsZipCode = UsPostalCode;

/**
 * Optional free-text field used on normalized records. Missing, `null`, and
 * whitespace-only values normalize to `null` rather than `""`.
 */
function nullableTextSchema(maxLength: number) {
  return z.preprocess((input: unknown) => {
    if (input === null || input === undefined) return null;
    if (typeof input === "string" && input.trim() === "") return null;
    return input;
  }, z.string().trim().min(1).max(maxLength).nullable());
}

/** Search-filter text: trimmed, non-empty, bounded. Matching is case-insensitive partial. */
function searchTextSchema(maxLength: number) {
  return z.string().trim().min(1).max(maxLength);
}

export const trimSchema = nullableTextSchema(100);
export const sellerNameSchema = nullableTextSchema(200);
export const engineSchema = nullableTextSchema(200);
export const nullableMakeSchema = nullableTextSchema(100);
export const nullableModelSchema = nullableTextSchema(100);
export const exteriorColorSchema = nullableTextSchema(100);
export const interiorColorSchema = nullableTextSchema(100);

export const searchTextFilterSchema = searchTextSchema(100);

/**
 * Normalized US listing location. Every field may be unknown (`null`), but at least
 * one field must be present and latitude/longitude must be provided together so
 * radius search can distinguish "unknown coordinates" from real coordinates.
 */
export const usLocationSchema = z
  .object({
    city: nullableTextSchema(100),
    state: usStateSchema.nullable().default(null),
    postalCode: usPostalCodeSchema.nullable().default(null),
    latitude: latitudeSchema.nullable().default(null),
    longitude: longitudeSchema.nullable().default(null),
  })
  .superRefine((location, ctx) => {
    const hasCoordinate = location.latitude !== null || location.longitude !== null;
    if ((location.latitude === null) !== (location.longitude === null)) {
      ctx.addIssue({
        code: "custom",
        message: "latitude and longitude must be provided together",
        path: ["latitude"],
      });
    }
    const hasAnyField =
      location.city !== null ||
      location.state !== null ||
      location.postalCode !== null ||
      hasCoordinate;
    if (!hasAnyField) {
      ctx.addIssue({
        code: "custom",
        message: "location must include at least one city, state, postal code, or coordinate",
      });
    }
  });

export type UsLocation = z.infer<typeof usLocationSchema>;

/**
 * Search location filter for the US market. At least one of city, state, or ZIP is
 * required; `radiusMiles` controls how far around the resolved location to search.
 */
export const searchLocationSchema = z
  .object({
    city: searchTextFilterSchema.optional(),
    state: usStateSchema.optional(),
    postalCode: usPostalCodeSchema.optional(),
  })
  .refine(
    (location) =>
      location.city !== undefined ||
      location.state !== undefined ||
      location.postalCode !== undefined,
    { message: "search location must include a city, state, or postal code" },
  );

export type SearchLocation = z.infer<typeof searchLocationSchema>;
