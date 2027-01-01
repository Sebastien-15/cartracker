/**
 * Version of the normalized domain schema. Bump when the shape of normalized
 * provider data changes so persisted records can be migrated or re-normalized.
 */
export const DOMAIN_SCHEMA_VERSION = 1;

export * from "./api.js";
export * from "./enums.js";
export * from "./listing.js";
export * from "./notifications.js";
export * from "./primitives.js";
export * from "./provider.js";
export * from "./provider-adapter.js";
export * from "./search.js";
export * from "./tracking.js";
export * from "./vehicle.js";
export * from "./vin.js";
