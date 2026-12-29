import { z } from "zod";

/**
 * Provider identifiers are lowercase kebab-case and are the only provider-specific
 * value the core application is allowed to see.
 */
export const providerIdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9][a-z0-9-]*$/, "Provider IDs must be lowercase kebab-case");

export type ProviderId = z.infer<typeof providerIdSchema>;

/**
 * Provider-assigned listing identifier. Treated as an opaque string; adapters are
 * responsible for mapping it to the provider's canonical stable identifier.
 */
export const providerListingIdSchema = z.string().trim().min(1).max(200);

export type ProviderListingId = z.infer<typeof providerListingIdSchema>;
