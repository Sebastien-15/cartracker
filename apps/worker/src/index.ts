import { CORE_PACKAGE_NAME } from "@cartracker/core";

/**
 * Background worker placeholder. Listing refresh and change-detection jobs are
 * implemented in Phase 3 (see docs/ARCHITECTURE.md).
 */
process.stdout.write(
  `CarTracker worker bootstrap (${CORE_PACKAGE_NAME}): background jobs are not implemented yet.\n`,
);
