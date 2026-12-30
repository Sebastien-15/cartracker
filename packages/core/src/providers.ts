import {
  type NormalizedListing,
  type ProviderAdapter,
  type ProviderErrorCode,
  type ProviderId,
  type ProviderInfo,
  type ProviderListingId,
  isProviderError,
  providerListingLookupSchema,
  providerStatusSchema,
} from "@cartracker/domain";
import type { ProviderRegistry } from "./registry.js";
import { sanitizeProviderMessage } from "./sanitize.js";
import type { SearchLogger } from "./search.js";
import { withProviderTimeout } from "./timeout.js";

export type ListingLookupOutcome =
  | { outcome: "found"; listing: NormalizedListing }
  | { outcome: "not_found" }
  | { outcome: "unavailable" }
  | { outcome: "provider_not_registered" }
  | { outcome: "provider_disabled" }
  | {
      outcome: "provider_error";
      providerId: ProviderId;
      code: ProviderErrorCode | "error";
      message: string;
    };

export interface ProviderServiceOptions {
  registry: ProviderRegistry;
  /** Timeout covering one provider detail/status call (default 5000 ms). */
  providerTimeoutMs?: number;
  logger?: SearchLogger;
}

const DEFAULT_PROVIDER_TIMEOUT_MS = 5000;

const defaultProviderLogger: SearchLogger = {
  warn(_message, context) {
    console.warn(JSON.stringify({ level: "warn", component: "provider", ...context }));
  },
};

function positiveTimeout(value: number | undefined): number {
  if (value === undefined) return DEFAULT_PROVIDER_TIMEOUT_MS;
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError("providerTimeoutMs must be a positive integer");
  }
  return value;
}

/**
 * Coordinates single-provider operations (listing detail and provider health) with
 * timeouts, response validation, and sanitized errors/logs. Providers are only ever
 * contacted through the shared adapter contract.
 */
export class ProviderService {
  private readonly registry: ProviderRegistry;
  private readonly providerTimeoutMs: number;
  private readonly logger: SearchLogger;

  constructor(options: ProviderServiceOptions) {
    this.registry = options.registry;
    this.providerTimeoutMs = positiveTimeout(options.providerTimeoutMs);
    this.logger = options.logger ?? defaultProviderLogger;
  }

  async getListing(
    providerId: ProviderId,
    providerListingId: ProviderListingId,
  ): Promise<ListingLookupOutcome> {
    const entry = this.registry.get(providerId);
    if (entry === undefined) return { outcome: "provider_not_registered" };
    if (!entry.enabled) return { outcome: "provider_disabled" };

    const startedAt = Date.now();
    try {
      const raw = await withProviderTimeout(
        entry.adapter.getVehicleDetails(providerListingId),
        this.providerTimeoutMs,
        providerId,
      );
      const parsed = providerListingLookupSchema.safeParse(raw);
      if (!parsed.success) {
        return this.lookupError(
          providerId,
          "malformed_response",
          `Provider "${providerId}" returned a malformed listing lookup result`,
          Date.now() - startedAt,
        );
      }
      if (parsed.data.outcome === "found") {
        if (parsed.data.listing.providerId !== providerId) {
          return this.lookupError(
            providerId,
            "malformed_response",
            `Provider "${providerId}" returned a listing attributed to another provider`,
            Date.now() - startedAt,
          );
        }
        return { outcome: "found", listing: parsed.data.listing };
      }
      return { outcome: parsed.data.outcome };
    } catch (error: unknown) {
      const code: ProviderErrorCode | "error" = isProviderError(error) ? error.code : "error";
      const rawMessage = isProviderError(error)
        ? error.message
        : error instanceof Error && error.message.trim().length > 0
          ? error.message
          : "Provider request failed";
      return this.lookupError(providerId, code, rawMessage, Date.now() - startedAt);
    }
  }

  /**
   * Report configured providers in registration order. Disabled providers are
   * reported as `disabled` without contacting the adapter.
   */
  async listProviders(): Promise<ProviderInfo[]> {
    return Promise.all(
      this.registry.listAll().map((entry) =>
        entry.enabled
          ? this.probeProvider(entry.adapter)
          : Promise.resolve<ProviderInfo>({
              providerId: entry.adapter.providerId,
              enabled: false,
              status: "disabled",
              checkedAt: null,
              message: null,
            }),
      ),
    );
  }

  private async probeProvider(adapter: ProviderAdapter): Promise<ProviderInfo> {
    const providerId = adapter.providerId;
    const startedAt = Date.now();
    try {
      const raw = await withProviderTimeout(
        adapter.getProviderStatus(),
        this.providerTimeoutMs,
        providerId,
      );
      const parsed = providerStatusSchema.safeParse(raw);
      if (!parsed.success || parsed.data.providerId !== providerId) {
        const message = `Provider "${providerId}" returned a malformed status result`;
        this.logProviderFailure(providerId, "malformed_response", message, Date.now() - startedAt);
        return {
          providerId,
          enabled: true,
          status: "error",
          checkedAt: new Date().toISOString(),
          message,
        };
      }
      return {
        providerId,
        enabled: true,
        status: parsed.data.status,
        checkedAt: parsed.data.checkedAt,
        message: parsed.data.message === null ? null : sanitizeProviderMessage(parsed.data.message),
      };
    } catch (error: unknown) {
      const code: ProviderErrorCode | "error" = isProviderError(error) ? error.code : "error";
      const rawMessage = isProviderError(error)
        ? error.message
        : error instanceof Error && error.message.trim().length > 0
          ? error.message
          : "Provider status check failed";
      this.logProviderFailure(providerId, code, rawMessage, Date.now() - startedAt);
      return {
        providerId,
        enabled: true,
        status: "error",
        checkedAt: new Date().toISOString(),
        message: sanitizeProviderMessage(rawMessage),
      };
    }
  }

  private lookupError(
    providerId: ProviderId,
    code: ProviderErrorCode | "error",
    rawMessage: string,
    durationMs: number,
  ): ListingLookupOutcome {
    const message = sanitizeProviderMessage(rawMessage);
    this.logger.warn("Provider listing lookup failed", {
      providerId,
      outcome: code,
      message,
      durationMs,
      listingCount: 0,
    });
    return { outcome: "provider_error", providerId, code, message };
  }

  private logProviderFailure(
    providerId: ProviderId,
    code: ProviderErrorCode | "error",
    rawMessage: string,
    durationMs: number,
  ): void {
    this.logger.warn("Provider status check failed", {
      providerId,
      outcome: code,
      message: sanitizeProviderMessage(rawMessage),
      durationMs,
      listingCount: 0,
    });
  }
}

export function createProviderService(options: ProviderServiceOptions): ProviderService {
  return new ProviderService(options);
}
