import { randomUUID } from "node:crypto";
import {
  type MonitoringSnapshot,
  ProviderRegistry,
  type RefreshOutcome,
  type RefreshPlan,
  REFRESH_OUTCOMES,
  computeRetryBackoffMs,
  fetchProviderListing,
  isFailureRefreshOutcome,
  outcomeForProviderErrorCode,
  parseStoredNotificationPreferences,
  planChangeEventNotifications,
  planExplicitUnavailableRefresh,
  planFoundListingRefresh,
  retryDelayForError,
  sanitizeProviderMessage,
  vehicleLabelFromParts,
} from "@cartracker/core";
import type { ListingChangeEventRow, Repositories } from "@cartracker/db";
import type { ProviderAdapter } from "@cartracker/domain";
import type { WorkerLogger } from "./logger.js";

export interface RefreshJobOptions {
  repos: Repositories;
  adapters: readonly ProviderAdapter[];
  /** Explicit per-provider enable/disable overrides. */
  providerEnabled?: Readonly<Record<string, boolean>>;
  logger: WorkerLogger;
  runId?: string;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  providerTimeoutMs?: number;
  providerConcurrency?: number;
  minProviderIntervalMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  retryMaxDelayMs?: number;
}

export interface ListingRefreshResult {
  trackedVehicleIds: number[];
  listingId: number;
  providerId: string;
  providerListingId: string;
  outcome: RefreshOutcome;
  errorCode: string | null;
  message: string | null;
  attempts: number;
  durationMs: number;
  checkedAt: string;
  changeTypes: string[];
  eventsCreated: number;
  notificationsCreated: number;
  priceObservationRecorded: boolean;
}

export interface SkippedRefreshTarget {
  listingId: number;
  providerId: string;
  reason: "provider_not_registered" | "provider_disabled" | "listing_missing" | "vehicle_missing";
}

export interface ProviderRefreshSummary {
  providerId: string;
  status: "ok" | "degraded" | "error";
  listingsChecked: number;
  outcomes: Partial<Record<RefreshOutcome, number>>;
  errorCodes: string[];
}

export interface RefreshRunResult {
  runId: string;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  checked: number;
  skipped: SkippedRefreshTarget[];
  outcomes: Record<RefreshOutcome, number>;
  results: ListingRefreshResult[];
  providers: ProviderRefreshSummary[];
}

interface RefreshTarget {
  trackedVehicleIds: number[];
  listingId: number;
  providerId: string;
  providerListingId: string;
  snapshot: MonitoringSnapshot;
}

const DEFAULT_PROVIDER_TIMEOUT_MS = 5000;
const DEFAULT_PROVIDER_CONCURRENCY = 2;
const DEFAULT_MIN_PROVIDER_INTERVAL_MS = 100;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_BASE_DELAY_MS = 500;
const DEFAULT_RETRY_MAX_DELAY_MS = 30_000;

function positiveInt(name: string, value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive integer`);
  }
  return value;
}

function nonNegativeInt(name: string, value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative integer`);
  }
  return value;
}

function emptyOutcomeCounts(): Record<RefreshOutcome, number> {
  return {
    unchanged: 0,
    changed: 0,
    explicitly_unavailable: 0,
    fetch_error: 0,
    rate_limited: 0,
    auth_failure: 0,
    provider_outage: 0,
    malformed_response: 0,
  };
}

function toMonitoringSnapshot(
  listing: NonNullable<ReturnType<Repositories["listings"]["getById"]>>,
  vehicle: NonNullable<ReturnType<Repositories["vehicles"]["getById"]>>,
): MonitoringSnapshot {
  return {
    listing: {
      id: listing.id,
      providerId: listing.providerId,
      providerListingId: listing.providerListingId,
      currentPriceCents: listing.currentPriceCents,
      previousPriceCents: listing.previousPriceCents,
      mileage: listing.mileage,
      condition: listing.condition,
      seller: listing.seller,
      city: listing.city,
      state: listing.state,
      postalCode: listing.postalCode,
      latitude: listing.latitude,
      longitude: listing.longitude,
      listingUrl: listing.listingUrl,
      images: listing.images,
      status: listing.status,
      lastCheckedAt: listing.lastCheckedAt,
    },
    vehicle: {
      id: vehicle.id,
      year: vehicle.year,
      make: vehicle.make,
      model: vehicle.model,
      trim: vehicle.trim,
      bodyStyle: vehicle.bodyStyle,
      transmission: vehicle.transmission,
      drivetrain: vehicle.drivetrain,
      fuelType: vehicle.fuelType,
      engine: vehicle.engine,
      exteriorColor: vehicle.exteriorColor,
      interiorColor: vehicle.interiorColor,
    },
  };
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      const item = items[index];
      if (item !== undefined) results[index] = await worker(item);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runWorker());
  await Promise.all(workers);
  return results;
}

function metadataRecord(value: unknown): Record<string, unknown> {
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    return { ...(value as Record<string, unknown>) };
  }
  return {};
}

function providerSummaryStatus(
  results: readonly ListingRefreshResult[],
): "ok" | "degraded" | "error" {
  const failed = results.filter((result) => isFailureRefreshOutcome(result.outcome)).length;
  if (failed === 0) return "ok";
  if (failed === results.length) return "error";
  return "degraded";
}

function applyPlan(
  repos: Repositories,
  listingId: number,
  vehicleId: number,
  plan: RefreshPlan,
  checkedAt: string,
): {
  eventsCreated: number;
  priceObservationRecorded: boolean;
  changeEvents: ListingChangeEventRow[];
} {
  // Insert idempotent history/events before mutating the current snapshot. If a
  // process crashes between these writes, a retry sees the same previous-version
  // keys and does not duplicate events/history.
  let eventsCreated = 0;
  const changeEvents: ListingChangeEventRow[] = [];
  for (const event of plan.events) {
    const inserted = repos.changeEvents.insertIfNew({
      listingId,
      changeType: event.changeType,
      oldValue: event.oldValue,
      newValue: event.newValue,
      detectedAt: checkedAt,
      idempotencyKey: event.idempotencyKey,
    });
    if (inserted.inserted) eventsCreated += 1;
    changeEvents.push(inserted.event);
  }

  let priceObservationRecorded = false;
  if (plan.priceObservation !== null) {
    repos.priceHistory.append({
      listingId,
      priceCents: plan.priceObservation.priceCents,
      observedAt: plan.priceObservation.observedAt,
      idempotencyKey: plan.priceObservation.idempotencyKey,
    });
    priceObservationRecorded = true;
  }

  repos.listings.update(listingId, {
    ...plan.listingUpdate,
    lastCheckedAt: checkedAt,
    lastCheckOutcome: plan.outcome,
  });
  if (plan.vehicleUpdate !== null) {
    repos.vehicles.update(vehicleId, {
      ...plan.vehicleUpdate,
      updatedAt: checkedAt,
    });
  }
  return { eventsCreated, priceObservationRecorded, changeEvents };
}

function createChangeEventNotifications(options: {
  repos: Repositories;
  changeEvents: readonly ListingChangeEventRow[];
  target: RefreshTarget;
  checkedAt: string;
}): number {
  const preferences = parseStoredNotificationPreferences(
    options.repos.settings.get()?.preferences ?? null,
  );
  const vehicleLabel = vehicleLabelFromParts({
    year: options.target.snapshot.vehicle.year,
    make: options.target.snapshot.vehicle.make,
    model: options.target.snapshot.vehicle.model,
    trim: options.target.snapshot.vehicle.trim,
  });
  let created = 0;
  for (const event of options.changeEvents) {
    const planned = planChangeEventNotifications({
      event: {
        id: event.id,
        listingId: event.listingId,
        changeType: event.changeType,
        oldValue: event.oldValue,
        newValue: event.newValue,
      },
      listing: {
        providerId: options.target.providerId,
        providerListingId: options.target.providerListingId,
      },
      vehicleLabel,
      preferences,
      now: options.checkedAt,
    });
    for (const notification of planned) {
      const result = options.repos.notifications.createIfNew({
        type: notification.type,
        channel: notification.channel,
        payload: notification.payload,
        listingId: notification.listingId,
        changeEventId: notification.changeEventId,
        savedSearchId: notification.savedSearchId,
        deliveryState: notification.deliveryState,
        deliveredAt: notification.deliveredAt,
        idempotencyKey: notification.idempotencyKey,
        createdAt: options.checkedAt,
        updatedAt: options.checkedAt,
      });
      if (result.inserted) created += 1;
    }
  }
  return created;
}

/**
 * Run one monitoring refresh pass over every tracked listing that references a
 * listing from an enabled/registered provider. Providers are processed with bounded
 * concurrency; listings within one provider are checked sequentially with a minimum
 * interval (throttle). Provider failures never change listing availability.
 */
export async function runRefreshJob(options: RefreshJobOptions): Promise<RefreshRunResult> {
  const { repos, logger } = options;
  const runId = options.runId ?? randomUUID();
  const now = options.now ?? (() => new Date());
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const providerTimeoutMs = positiveInt(
    "providerTimeoutMs",
    options.providerTimeoutMs,
    DEFAULT_PROVIDER_TIMEOUT_MS,
  );
  const providerConcurrency = positiveInt(
    "providerConcurrency",
    options.providerConcurrency,
    DEFAULT_PROVIDER_CONCURRENCY,
  );
  const minProviderIntervalMs = nonNegativeInt(
    "minProviderIntervalMs",
    options.minProviderIntervalMs,
    DEFAULT_MIN_PROVIDER_INTERVAL_MS,
  );
  const maxRetries = nonNegativeInt("maxRetries", options.maxRetries, DEFAULT_MAX_RETRIES);
  const retryBaseDelayMs = nonNegativeInt(
    "retryBaseDelayMs",
    options.retryBaseDelayMs,
    DEFAULT_RETRY_BASE_DELAY_MS,
  );
  const retryMaxDelayMs = nonNegativeInt(
    "retryMaxDelayMs",
    options.retryMaxDelayMs,
    DEFAULT_RETRY_MAX_DELAY_MS,
  );

  const started = now();
  const startedAt = started.toISOString();
  const startedMs = started.getTime();
  const registry = new ProviderRegistry(
    options.adapters,
    options.providerEnabled !== undefined ? { enabled: options.providerEnabled } : {},
  );

  const skipped: SkippedRefreshTarget[] = [];
  const targetsByListing = new Map<number, RefreshTarget>();

  for (const tracked of repos.trackedVehicles.list()) {
    if (tracked.listingId === null) continue;
    const listing = repos.listings.getById(tracked.listingId);
    if (listing === undefined) {
      skipped.push({
        listingId: tracked.listingId,
        providerId: "unknown",
        reason: "listing_missing",
      });
      continue;
    }
    const entry = registry.get(listing.providerId);
    if (entry === undefined) {
      skipped.push({
        listingId: listing.id,
        providerId: listing.providerId,
        reason: "provider_not_registered",
      });
      continue;
    }
    if (!entry.enabled) {
      skipped.push({
        listingId: listing.id,
        providerId: listing.providerId,
        reason: "provider_disabled",
      });
      continue;
    }
    const vehicle = repos.vehicles.getById(listing.vehicleId);
    if (vehicle === undefined) {
      skipped.push({
        listingId: listing.id,
        providerId: listing.providerId,
        reason: "vehicle_missing",
      });
      continue;
    }
    const existing = targetsByListing.get(listing.id);
    if (existing !== undefined) {
      existing.trackedVehicleIds.push(tracked.id);
      continue;
    }
    targetsByListing.set(listing.id, {
      trackedVehicleIds: [tracked.id],
      listingId: listing.id,
      providerId: listing.providerId,
      providerListingId: listing.providerListingId,
      snapshot: toMonitoringSnapshot(listing, vehicle),
    });
  }

  const groups = new Map<string, RefreshTarget[]>();
  for (const target of targetsByListing.values()) {
    const group = groups.get(target.providerId);
    if (group === undefined) groups.set(target.providerId, [target]);
    else group.push(target);
  }

  const outcomes = emptyOutcomeCounts();
  const results: ListingRefreshResult[] = [];
  const providers: ProviderRefreshSummary[] = [];

  const providerIds = [...groups.keys()].sort();
  await mapWithConcurrency(providerIds, providerConcurrency, async (providerId) => {
    const group = groups.get(providerId) ?? [];
    const adapter = registry.get(providerId)?.adapter;
    if (adapter === undefined) return;

    let lastRequestStartedAt: number | null = null;
    async function throttle(): Promise<void> {
      if (minProviderIntervalMs > 0 && lastRequestStartedAt !== null) {
        const elapsed = now().getTime() - lastRequestStartedAt;
        if (elapsed < minProviderIntervalMs) {
          await sleep(minProviderIntervalMs - elapsed);
        }
      }
      lastRequestStartedAt = now().getTime();
    }

    const providerResults: ListingRefreshResult[] = [];
    for (const target of group) {
      const listingStartedMs = now().getTime();
      let attempts = 0;
      let finalLookup: Awaited<ReturnType<typeof fetchProviderListing>> | null = null;

      while (attempts <= maxRetries) {
        attempts += 1;
        await throttle();
        const lookup = await fetchProviderListing(
          adapter,
          target.providerListingId,
          providerTimeoutMs,
        );
        finalLookup = lookup;
        if (lookup.outcome !== "error" || !lookup.retryable || attempts > maxRetries) {
          break;
        }
        const delay = retryDelayForError(attempts, lookup.retryAfterSeconds, {
          baseDelayMs: retryBaseDelayMs,
          maxDelayMs: retryMaxDelayMs,
          ...(options.random !== undefined ? { random: options.random } : {}),
        });
        if (delay > retryMaxDelayMs) break;
        if (delay > 0) await sleep(delay);
      }

      const checkedAt = now().toISOString();
      const durationMs = Math.max(0, now().getTime() - listingStartedMs);
      if (finalLookup === null) {
        throw new Error("Refresh lookup produced no result");
      }

      let outcome: RefreshOutcome;
      let errorCode: string | null = null;
      let message: string | null = null;
      let changeTypes: string[] = [];
      let eventsCreated = 0;
      let notificationsCreated = 0;
      let priceObservationRecorded = false;

      if (finalLookup.outcome === "error") {
        outcome = outcomeForProviderErrorCode(finalLookup.code);
        errorCode = finalLookup.code;
        message = sanitizeProviderMessage(finalLookup.message);
        // Failures record check time/outcome only: availability and listing
        // fields stay exactly as they were before the failed check.
        repos.listings.update(target.listingId, {
          lastCheckedAt: checkedAt,
          lastCheckOutcome: outcome,
        });
      } else {
        let plan: RefreshPlan;
        if (finalLookup.outcome === "found") {
          plan = planFoundListingRefresh(target.snapshot, finalLookup.listing, {
            checkedAt,
            hasPriceHistory: repos.priceHistory.listByListingId(target.listingId).length > 0,
          });
        } else {
          plan = planExplicitUnavailableRefresh(target.snapshot, finalLookup.outcome, checkedAt);
        }
        outcome = plan.outcome;
        const applied = applyPlan(
          repos,
          target.listingId,
          target.snapshot.vehicle.id,
          plan,
          checkedAt,
        );
        changeTypes = plan.events.map((event) => event.changeType);
        eventsCreated = applied.eventsCreated;
        priceObservationRecorded = applied.priceObservationRecorded;
        notificationsCreated = createChangeEventNotifications({
          repos,
          changeEvents: applied.changeEvents,
          target,
          checkedAt,
        });
      }

      const result: ListingRefreshResult = {
        trackedVehicleIds: target.trackedVehicleIds,
        listingId: target.listingId,
        providerId: target.providerId,
        providerListingId: target.providerListingId,
        outcome,
        errorCode,
        message,
        attempts,
        durationMs,
        checkedAt,
        changeTypes,
        eventsCreated,
        notificationsCreated,
        priceObservationRecorded,
      };
      providerResults.push(result);
      results.push(result);
      outcomes[outcome] += 1;

      if (isFailureRefreshOutcome(outcome)) {
        logger.warn("Tracked listing refresh failed", {
          runId,
          providerId: target.providerId,
          listingId: target.listingId,
          outcome,
          errorCode,
          attempts,
          durationMs,
          providerMessage: message,
        });
      } else if (outcome === "changed" || outcome === "explicitly_unavailable") {
        logger.info("Tracked listing refreshed", {
          runId,
          providerId: target.providerId,
          listingId: target.listingId,
          outcome,
          changeTypes,
          eventsCreated,
          notificationsCreated,
          attempts,
          durationMs,
        });
      }
    }

    const providerStatus = providerSummaryStatus(providerResults);
    const providerOutcomeCounts: Partial<Record<RefreshOutcome, number>> = {};
    for (const outcomeKey of REFRESH_OUTCOMES) {
      const count = providerResults.filter((result) => result.outcome === outcomeKey).length;
      if (count > 0) providerOutcomeCounts[outcomeKey] = count;
    }
    const errorCodes = [
      ...new Set(
        providerResults
          .map((result) => result.errorCode)
          .filter((code): code is string => code !== null),
      ),
    ].sort();
    const existingProvider = repos.providers.getById(providerId);
    const metadata = {
      ...metadataRecord(existingProvider?.metadata),
      lastRefresh: {
        runId,
        checkedAt: now().toISOString(),
        status: providerStatus,
        listingsChecked: providerResults.length,
        outcomes: providerOutcomeCounts,
        errorCodes,
      },
    };
    repos.providers.setStatus(providerId, providerStatus, {
      metadata,
      updatedAt: now().toISOString(),
    });
    providers.push({
      providerId,
      status: providerStatus,
      listingsChecked: providerResults.length,
      outcomes: providerOutcomeCounts,
      errorCodes,
    });
  });

  results.sort((a, b) => a.listingId - b.listingId || a.providerId.localeCompare(b.providerId));
  providers.sort((a, b) => a.providerId.localeCompare(b.providerId));
  const finished = now();
  const finishedAt = finished.toISOString();
  const durationMs = Math.max(0, finished.getTime() - startedMs);
  logger.info("Worker refresh run completed", {
    runId,
    checked: results.length,
    skipped: skipped.length,
    outcomes,
    durationMs,
  });

  return {
    runId,
    startedAt,
    finishedAt,
    durationMs,
    checked: results.length,
    skipped,
    outcomes,
    results,
    providers,
  };
}

export { computeRetryBackoffMs };
