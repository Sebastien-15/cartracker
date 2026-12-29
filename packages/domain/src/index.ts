import { z } from "zod";

/**
 * Version of the normalized domain schema. Bump when the shape of normalized
 * provider data changes so persisted records can be migrated or re-normalized.
 */
export const DOMAIN_SCHEMA_VERSION = 1;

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
