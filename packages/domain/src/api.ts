import { z } from "zod";
import { normalizedListingSchema } from "./listing.js";
import { longitudeSchema, latitudeSchema, utcDateTimeSchema } from "./primitives.js";
import { providerIdSchema } from "./provider.js";
import { PROVIDER_ERROR_CODES } from "./provider-adapter.js";
import { searchSortSchema } from "./search.js";

/** Shared HTTP API response schemas/types used by the server and web client. */

export const SEARCH_LOCATION_SOURCES = ["postal_code", "city_state", "city", "state"] as const;
export const searchLocationSourceSchema = z.enum(SEARCH_LOCATION_SOURCES);

export const resolvedSearchLocationSchema = z.object({
  latitude: latitudeSchema,
  longitude: longitudeSchema,
  source: searchLocationSourceSchema,
  city: z.string().nullable(),
  state: z.string().nullable(),
  postalCode: z.string().nullable(),
});
export type ResolvedSearchLocationResponse = z.infer<typeof resolvedSearchLocationSchema>;

export const searchListingSchema = normalizedListingSchema.extend({
  distanceMiles: z.number().finite().min(0).nullable(),
});
export type SearchListingResponse = z.infer<typeof searchListingSchema>;

export const providerSearchOutcomeSchema = z.enum(["ok", ...PROVIDER_ERROR_CODES, "error"]);
export type ProviderSearchOutcomeResponse = z.infer<typeof providerSearchOutcomeSchema>;

export const searchProviderStatusSchema = z.object({
  providerId: providerIdSchema,
  outcome: providerSearchOutcomeSchema,
  message: z.string().nullable(),
  durationMs: z.number().int().min(0),
  listingCount: z.number().int().min(0),
});
export type SearchProviderStatusResponse = z.infer<typeof searchProviderStatusSchema>;

export const searchResponseSchema = z.object({
  listings: z.array(searchListingSchema),
  total: z.number().int().min(0),
  page: z.number().int().min(1),
  limit: z.number().int().min(1),
  sort: searchSortSchema,
  providerStatuses: z.array(searchProviderStatusSchema),
  resolvedLocation: resolvedSearchLocationSchema.nullable(),
});
export type SearchResponse = z.infer<typeof searchResponseSchema>;

export const listingDetailResponseSchema = z.object({
  listing: normalizedListingSchema,
});
export type ListingDetailResponse = z.infer<typeof listingDetailResponseSchema>;

export const PROVIDER_INFO_STATUS_VALUES = ["ok", "degraded", "error", "disabled"] as const;
export const providerInfoStatusSchema = z.enum(PROVIDER_INFO_STATUS_VALUES);

export const providerInfoSchema = z.object({
  providerId: providerIdSchema,
  enabled: z.boolean(),
  status: providerInfoStatusSchema,
  checkedAt: utcDateTimeSchema.nullable(),
  message: z.string().nullable(),
});
export type ProviderInfo = z.infer<typeof providerInfoSchema>;

export const providersResponseSchema = z.object({
  providers: z.array(providerInfoSchema),
});
export type ProvidersResponse = z.infer<typeof providersResponseSchema>;

export const validationDetailSchema = z.object({
  path: z.string(),
  message: z.string(),
});
export type ValidationDetail = z.infer<typeof validationDetailSchema>;

export const apiErrorSchema = z.object({
  error: z.string(),
  message: z.string(),
  details: z.array(validationDetailSchema).optional(),
  providerId: providerIdSchema.optional(),
  outcome: providerSearchOutcomeSchema.optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
