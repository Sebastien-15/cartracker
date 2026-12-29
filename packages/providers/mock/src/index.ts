import { type ProviderId, providerIdSchema } from "@cartracker/domain";

/**
 * Identifier for the built-in mock provider. The mock adapter implementation and
 * its fixture data are added in Phase 1 (see docs/PROVIDERS.md).
 */
export const MOCK_PROVIDER_ID: ProviderId = providerIdSchema.parse("mock");
