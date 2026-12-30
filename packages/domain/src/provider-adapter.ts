import { z } from "zod";
import { normalizedListingSchema, type NormalizedListing } from "./listing.js";
import { utcDateTimeSchema } from "./primitives.js";
import { providerIdSchema, type ProviderId, type ProviderListingId } from "./provider.js";
import type { SearchFilters } from "./search.js";

/**
 * Shared provider adapter contract. Every provider package implements
 * `ProviderAdapter` and returns normalized domain types only.
 *
 * Failure handling contract:
 * - Transport, authentication, throttling, parsing, and outage failures throw a
 *   `ProviderError` with an explicit code. They must never be reported as an
 *   "unavailable" listing.
 * - Explicit not-found/unavailable signals from the source are returned as
 *   `ProviderListingLookup` outcomes.
 * - Error messages must never include credentials, raw provider payloads, or VINs.
 */

export const PROVIDER_ERROR_CODES = [
  "timeout",
  "rate_limited",
  "auth_failed",
  "provider_unreachable",
  "malformed_response",
  "invalid_request",
  "unexpected_error",
] as const;

export const providerErrorCodeSchema = z.enum(PROVIDER_ERROR_CODES);
export type ProviderErrorCode = z.infer<typeof providerErrorCodeSchema>;

const RETRYABLE_PROVIDER_ERROR_CODES: ReadonlySet<ProviderErrorCode> = new Set([
  "timeout",
  "rate_limited",
  "provider_unreachable",
]);

export interface ProviderErrorOptions {
  providerId: ProviderId;
  cause?: unknown;
  /** Server-supplied retry hint in seconds when the provider gave one (for example `Retry-After`). */
  retryAfterSeconds?: number | null;
}

/** Typed provider failure. Never represents an explicit listing unavailability. */
export class ProviderError extends Error {
  readonly code: ProviderErrorCode;
  readonly providerId: ProviderId;
  readonly retryable: boolean;
  readonly retryAfterSeconds: number | null;

  constructor(code: ProviderErrorCode, message: string, options: ProviderErrorOptions) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "ProviderError";
    this.code = code;
    this.providerId = options.providerId;
    this.retryable = RETRYABLE_PROVIDER_ERROR_CODES.has(code);
    this.retryAfterSeconds = options.retryAfterSeconds ?? null;
  }
}

export function isProviderError(error: unknown): error is ProviderError {
  return error instanceof ProviderError;
}

export const PROVIDER_STATUS_VALUES = ["ok", "degraded", "error"] as const;
export const providerStatusValueSchema = z.enum(PROVIDER_STATUS_VALUES);
export type ProviderStatusValue = z.infer<typeof providerStatusValueSchema>;

/** Cheap status/health result returned by `getProviderStatus`. */
export const providerStatusSchema = z.object({
  providerId: providerIdSchema,
  status: providerStatusValueSchema,
  checkedAt: utcDateTimeSchema,
  /** Safe, operator-facing summary. Never contains secrets, payloads, or VINs. */
  message: z.string().trim().min(1).max(500).nullable().default(null),
});
export type ProviderStatus = z.infer<typeof providerStatusSchema>;

/** Optional paging parameters for provider search. Providers may return their own cursor. */
export interface ProviderSearchOptions {
  cursor?: string | null;
  limit?: number;
}

export const providerSearchOptionsSchema = z.object({
  cursor: z.string().trim().min(1).max(500).nullable().optional(),
  limit: z.number().int().min(1).max(100).optional(),
});

/** Normalized search result from one provider. */
export const providerSearchResultSchema = z.object({
  listings: z.array(normalizedListingSchema),
  /** Opaque cursor for the next provider page, or `null` when exhausted. */
  nextCursor: z.string().trim().min(1).max(500).nullable().default(null),
  /** Provider-reported total when available. */
  total: z.number().int().min(0).nullable().default(null),
});
export type ProviderSearchResult = z.infer<typeof providerSearchResultSchema>;

/** Explicit detail lookup outcomes. Transport/parse failures throw `ProviderError`. */
export const providerListingLookupSchema = z.discriminatedUnion("outcome", [
  z.object({
    outcome: z.literal("found"),
    listing: normalizedListingSchema,
  }),
  z.object({ outcome: z.literal("not_found") }),
  z.object({ outcome: z.literal("unavailable") }),
]);
export type ProviderListingLookup = z.infer<typeof providerListingLookupSchema>;

export interface ProviderAdapter {
  readonly providerId: ProviderId;
  searchVehicles(
    filters: SearchFilters,
    options?: ProviderSearchOptions,
  ): Promise<ProviderSearchResult>;
  getVehicleDetails(providerListingId: ProviderListingId): Promise<ProviderListingLookup>;
  getProviderStatus(): Promise<ProviderStatus>;
  /**
   * Validate and convert an untrusted provider payload into a normalized listing.
   * Implementations must strip VINs and must throw `ProviderError` with code
   * `"malformed_response"` for invalid payloads.
   */
  normalizeVehicleData(rawData: unknown): NormalizedListing;
}
