import {
  type SearchCoordinator,
  checkSavedSearchMatches,
  parseSavedSearchCriteria,
  parseStoredNotificationPreferences,
} from "@cartracker/core";
import type { NotificationRow, Repositories, SavedSearchRow } from "@cartracker/db";
import {
  type CreateSavedSearchRequest,
  type NormalizedListing,
  type Notification,
  type NotificationListResponse,
  type NotificationPreferences,
  type SavedSearch,
  type SavedSearchCheckResponse,
  type SavedSearchListResponse,
  type UpdateNotificationPreferencesRequest,
  notificationListResponseSchema,
  notificationPreferencesSchema,
  notificationSchema,
  savedSearchCheckResponseSchema,
  savedSearchListResponseSchema,
  savedSearchSchema,
} from "@cartracker/domain";

export interface PreferencesValidationIssue {
  path: readonly PropertyKey[];
  message: string;
}

export type UpdatePreferencesResult =
  | { success: true; preferences: NotificationPreferences }
  | { success: false; issues: PreferencesValidationIssue[] };

export interface NotificationServiceOptions {
  repos: Repositories;
  coordinator: SearchCoordinator;
  persistListing: (listing: NormalizedListing) => { listingId: number };
  now?: () => Date;
}

export interface ListNotificationsQuery {
  unreadOnly?: boolean;
  limit?: number;
  offset?: number;
}

export interface NotificationService {
  getPreferences(): NotificationPreferences;
  updatePreferences(patch: UpdateNotificationPreferencesRequest): UpdatePreferencesResult;
  savePreferences(preferences: NotificationPreferences): NotificationPreferences;
  listNotifications(query?: ListNotificationsQuery): NotificationListResponse;
  getNotification(id: number): Notification | undefined;
  setNotificationRead(id: number, read: boolean): Notification | undefined;
  markAllNotificationsRead(): { updated: number; unreadCount: number };
  listSavedSearches(): SavedSearchListResponse;
  getSavedSearch(id: number): SavedSearch | undefined;
  createSavedSearch(input: CreateSavedSearchRequest): SavedSearch;
  deleteSavedSearch(id: number): boolean;
  checkSavedSearches(): Promise<SavedSearchCheckResponse>;
}

function toNotification(row: NotificationRow): Notification {
  return notificationSchema.parse({
    id: row.id,
    type: row.type,
    channel: row.channel,
    payload: row.payload ?? null,
    listingId: row.listingId,
    changeEventId: row.changeEventId,
    savedSearchId: row.savedSearchId,
    readAt: row.readAt,
    deliveryState: row.deliveryState,
    deliveredAt: row.deliveredAt,
    deliveryAttempts: row.deliveryAttempts,
    lastDeliveryError: row.lastDeliveryError,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

function toSavedSearch(row: SavedSearchRow): SavedSearch {
  return savedSearchSchema.parse({
    id: row.id,
    name: row.name,
    criteria: row.criteria,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

export function createNotificationService(
  options: NotificationServiceOptions,
): NotificationService {
  const { repos, coordinator, persistListing } = options;
  const now = options.now ?? (() => new Date());
  const nowIso = (): string => now().toISOString();

  return {
    getPreferences() {
      const row = repos.settings.get();
      return row === undefined
        ? parseStoredNotificationPreferences(null)
        : parseStoredNotificationPreferences(row.preferences);
    },

    updatePreferences(patch) {
      const current = this.getPreferences();
      const merged = {
        events: {
          ...current.events,
          ...(patch.events ?? {}),
        },
        channels: {
          ...current.channels,
          ...(patch.channels ?? {}),
        },
        emailAddress: patch.emailAddress !== undefined ? patch.emailAddress : current.emailAddress,
      };
      const parsed = notificationPreferencesSchema.safeParse(merged);
      if (!parsed.success) {
        return {
          success: false,
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path,
            message: issue.message,
          })),
        };
      }
      this.savePreferences(parsed.data);
      return { success: true, preferences: parsed.data };
    },

    savePreferences(preferences) {
      const parsed = notificationPreferencesSchema.parse(preferences);
      repos.settings.save(parsed, { updatedAt: nowIso() });
      return parsed;
    },

    listNotifications(query = {}) {
      const options = {
        ...(query.unreadOnly !== undefined ? { unreadOnly: query.unreadOnly } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(query.offset !== undefined ? { offset: query.offset } : {}),
      };
      const rows = repos.notifications.list(options);
      return notificationListResponseSchema.parse({
        notifications: rows.map(toNotification),
        unreadCount: repos.notifications.countUnread(),
        total: repos.notifications.list().length,
      });
    },

    getNotification(id) {
      const row = repos.notifications.getById(id);
      return row === undefined ? undefined : toNotification(row);
    },

    setNotificationRead(id, read) {
      const existing = repos.notifications.getById(id);
      if (existing === undefined) return undefined;
      const timestamp = nowIso();
      const updated = repos.notifications.setReadAt(id, read ? timestamp : null, timestamp);
      return updated === undefined ? undefined : toNotification(updated);
    },

    markAllNotificationsRead() {
      const updated = repos.notifications.markAllRead(nowIso());
      return { updated, unreadCount: repos.notifications.countUnread() };
    },

    listSavedSearches() {
      return savedSearchListResponseSchema.parse({
        savedSearches: repos.savedSearches.list().map(toSavedSearch),
      });
    },

    getSavedSearch(id) {
      const row = repos.savedSearches.getById(id);
      return row === undefined ? undefined : toSavedSearch(row);
    },

    createSavedSearch(input) {
      const criteria = parseSavedSearchCriteria(input.criteria);
      const row = repos.savedSearches.create({
        name: input.name,
        criteria,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      });
      return toSavedSearch(row);
    },

    deleteSavedSearch(id) {
      return repos.savedSearches.remove(id);
    },

    async checkSavedSearches() {
      const preferences = this.getPreferences();
      const results = [];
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
          persistListing,
          createNotification(planned) {
            const timestamp = nowIso();
            const result = repos.notifications.createIfNew({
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
            return result.inserted;
          },
        });
        results.push(outcome);
      }
      return savedSearchCheckResponseSchema.parse({ results });
    },
  };
}
