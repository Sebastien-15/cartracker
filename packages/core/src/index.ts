export * from "./geo.js";
export * from "./registry.js";
export * from "./search.js";

/**
 * Core application logic: search coordination, duplicate detection, change
 * detection, and normalization helpers live here (planned, see
 * docs/ARCHITECTURE.md). Nothing provider-specific may be imported by this package.
 */
export const CORE_PACKAGE_NAME = "@cartracker/core";
