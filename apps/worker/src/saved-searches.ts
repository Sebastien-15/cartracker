import {
  ProviderRegistry,
  type SavedSearchCheckOutcome,
  type SearchLogger,
  checkSavedSearchMatches,
  createSearchCoordinator,
  parseStoredNotificationPreferences,
} from "@cartracker/core";
import type { Repositories } from "@cartracker/db";
import type { ProviderAdapter } from "@cartracker/domain";
import type { WorkerLogger } from "./logger.js";
import { ensureListingForSavedSearch } from "./listing-store.js";

export interface SavedSearchJobOptions {
  repos: Repositories;
  adapters: readonly ProviderAdapter[];
  logger: WorkerLogger;
  providerEnabled?: Readonly<Record<string, boolean>>;
  providerTimeoutMs?: number;
  maxConcurrency?: number;
  now?: () => Date;
}

export interface SavedSearchJobResult {
  checked: number;
  matchedListings: number;
  notificationsCreated: number;
  results: SavedSearchCheckOutcome[];
}

/**
 * Evaluate every stored saved search against enabled providers and create
 * idempotent `new_match` notifications. Provider failures are isolated by the search
 * coordinator and never mark listings unavailable.
 */
export async function runSavedSearchJob(
  options: SavedSearchJobOptions,
): Promise<SavedSearchJobResult> {
  const { repos, logger } = options;
  const now = options.now ?? (() => new Date());
  const searchLogger: SearchLogger = {
    warn(message, context) {
      logger.warn(message, { component: "saved-search", ...context });
    },
  };
  const registry = new ProviderRegistry(
    options.adapters,
    options.providerEnabled !== undefined ? { enabled: options.providerEnabled } : {},
  );
  const coordinator = createSearchCoordinator({
    registry,
    logger: searchLogger,
    ...(options.providerTimeoutMs !== undefined
      ? { providerTimeoutMs: options.providerTimeoutMs }
      : {}),
    ...(options.maxConcurrency !== undefined ? { maxConcurrency: options.maxConcurrency } : {}),
  });
  const preferences = parseStoredNotificationPreferences(repos.settings.get()?.preferences ?? null);
  const results: SavedSearchCheckOutcome[] = [];
  for (const savedSearch of repos.savedSearches.list()) {
    const outcome = await checkSavedSearchMatches({
      savedSearch: {
        id: savedSearch.id,
        name: savedSearch.name,
        criteria: savedSearch.criteria,
      },
      coordinator,
      preferences,
      now,
      maxPages: 2,
      persistListing(listing) {
        return ensureListingForSavedSearch(repos, listing, now().toISOString());
      },
      createNotification(planned) {
        const timestamp = now().toISOString();
        const inserted = repos.notifications.createIfNew({
          type: planned.type,
          channel: planned.channel,
          payload: planned.payload,
          listingId: planned.listingId,
          changeEventId: planned.changeEventId,
          savedSearchId: planned.savedSearchId,
          deliveryState: planned.deliveryState,
          deliveredAt: planned.deliveredAt,
          idempotencyKey: planned.idempotencyKey,
          createdAt: timestamp,
          updatedAt: timestamp,
        });
        return inserted.inserted;
      },
    });
    results.push(outcome);
  }
  const matchedListings = results.reduce((total, item) => total + item.matchedListings, 0);
  const notificationsCreated = results.reduce(
    (total, item) => total + item.notificationsCreated,
    0,
  );
  logger.info("Saved search check completed", {
    checked: results.length,
    matchedListings,
    notificationsCreated,
  });
  return {
    checked: results.length,
    matchedListings,
    notificationsCreated,
    results,
  };
}
