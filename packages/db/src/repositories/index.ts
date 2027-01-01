import type { CarTrackerDatabase } from "../schema.js";
import { createChangeEventRepository, type ChangeEventRepository } from "./change-events.js";
import { createListingRepository, type ListingRepository } from "./listings.js";
import { createNotificationRepository, type NotificationRepository } from "./notifications.js";
import { createPriceHistoryRepository, type PriceHistoryRepository } from "./price-history.js";
import { createProviderRepository, type ProviderRepository } from "./providers.js";
import {
  createRecentlyViewedRepository,
  type RecentlyViewedRepository,
} from "./recently-viewed.js";
import { createSavedSearchRepository, type SavedSearchRepository } from "./saved-searches.js";
import { createSettingsRepository, type SettingsRepository } from "./settings.js";
import {
  createTrackedVehicleRepository,
  type TrackedVehicleRepository,
} from "./tracked-vehicles.js";
import { createVehicleRepository, type VehicleRepository } from "./vehicles.js";

export interface Repositories {
  providers: ProviderRepository;
  vehicles: VehicleRepository;
  listings: ListingRepository;
  recentlyViewed: RecentlyViewedRepository;
  priceHistory: PriceHistoryRepository;
  changeEvents: ChangeEventRepository;
  trackedVehicles: TrackedVehicleRepository;
  savedSearches: SavedSearchRepository;
  notifications: NotificationRepository;
  settings: SettingsRepository;
}

/** Create typed repositories bound to an open CarTracker database. */
export function createRepositories(db: CarTrackerDatabase): Repositories {
  return {
    providers: createProviderRepository(db),
    vehicles: createVehicleRepository(db),
    listings: createListingRepository(db),
    recentlyViewed: createRecentlyViewedRepository(db),
    priceHistory: createPriceHistoryRepository(db),
    changeEvents: createChangeEventRepository(db),
    trackedVehicles: createTrackedVehicleRepository(db),
    savedSearches: createSavedSearchRepository(db),
    notifications: createNotificationRepository(db),
    settings: createSettingsRepository(db),
  };
}

export * from "./change-events.js";
export * from "./listings.js";
export * from "./notifications.js";
export * from "./price-history.js";
export * from "./providers.js";
export * from "./recently-viewed.js";
export * from "./saved-searches.js";
export * from "./settings.js";
export * from "./tracked-vehicles.js";
export * from "./vehicles.js";
