export * from "./comparison.js";
export * from "./email-delivery.js";
export * from "./geo.js";
export * from "./monitoring.js";
export * from "./notifications.js";
export * from "./provider-lookup.js";
export * from "./providers.js";
export * from "./registry.js";
export * from "./sanitize.js";
export * from "./search.js";
export * from "./timeout.js";

/**
 * Core application logic: search coordination, provider lookup/health, duplicate
 * detection, and change detection live here. Nothing provider-specific may be
 * imported by this package.
 */
export const CORE_PACKAGE_NAME = "@cartracker/core";
