import {
  type NormalizedListing,
  type ProviderAdapter,
  type ProviderErrorCode,
  type ProviderId,
  type ProviderListingId,
  isProviderError,
  providerListingLookupSchema,
} from "@cartracker/domain";
import { sanitizeProviderMessage } from "./sanitize.js";
import { withProviderTimeout } from "./timeout.js";

export type ProviderLookupErrorCode = ProviderErrorCode | "error";

export type ProviderListingFetchResult =
  | { outcome: "found"; listing: NormalizedListing }
  | { outcome: "not_found" }
  | { outcome: "unavailable" }
  | {
      outcome: "error";
      providerId: ProviderId;
      code: ProviderLookupErrorCode;
      message: string;
      retryable: boolean;
      retryAfterSeconds: number | null;
    };

/**
 * Fetch and validate one provider listing detail lookup with a timeout. Transport
 * failures are returned as a sanitized error result instead of throwing; explicit
 * not-found/unavailable outcomes remain distinct from failures.
 */
export async function fetchProviderListing(
  adapter: ProviderAdapter,
  providerListingId: ProviderListingId,
  timeoutMs: number,
): Promise<ProviderListingFetchResult> {
  const providerId = adapter.providerId;
  try {
    const raw = await withProviderTimeout(
      adapter.getVehicleDetails(providerListingId),
      timeoutMs,
      providerId,
    );
    const parsed = providerListingLookupSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        outcome: "error",
        providerId,
        code: "malformed_response",
        message: sanitizeProviderMessage(
          `Provider "${providerId}" returned a malformed listing lookup result`,
        ),
        retryable: false,
        retryAfterSeconds: null,
      };
    }
    if (parsed.data.outcome === "found") {
      if (parsed.data.listing.providerId !== providerId) {
        return {
          outcome: "error",
          providerId,
          code: "malformed_response",
          message: sanitizeProviderMessage(
            `Provider "${providerId}" returned a listing attributed to another provider`,
          ),
          retryable: false,
          retryAfterSeconds: null,
        };
      }
      return { outcome: "found", listing: parsed.data.listing };
    }
    return { outcome: parsed.data.outcome };
  } catch (error: unknown) {
    const code: ProviderLookupErrorCode = isProviderError(error) ? error.code : "error";
    const rawMessage = isProviderError(error)
      ? error.message
      : error instanceof Error && error.message.trim().length > 0
        ? error.message
        : "Provider request failed";
    return {
      outcome: "error",
      providerId,
      code,
      message: sanitizeProviderMessage(rawMessage),
      retryable: isProviderError(error) ? error.retryable : false,
      retryAfterSeconds: isProviderError(error) ? error.retryAfterSeconds : null,
    };
  }
}
