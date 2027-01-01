import { and, desc, eq, isNull, type SQL } from "drizzle-orm";
import { type CarTrackerDatabase, notifications, type NotificationRow } from "../schema.js";
import type { JsonObject, NotificationChannel, NotificationDeliveryState } from "../types.js";
import { nowIso } from "./helpers.js";

export interface CreateNotificationInput {
  type: string;
  channel?: NotificationChannel;
  payload?: JsonObject | null;
  listingId?: number | null;
  changeEventId?: number | null;
  savedSearchId?: number | null;
  readAt?: string | null;
  deliveryState?: NotificationDeliveryState;
  deliveredAt?: string | null;
  idempotencyKey?: string | null;
  deliveryAttempts?: number;
  lastDeliveryError?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CreateNotificationIfNewInput extends CreateNotificationInput {
  idempotencyKey: string;
}

export interface CreateNotificationIfNewResult {
  notification: NotificationRow;
  inserted: boolean;
}

export interface ListNotificationsOptions {
  unreadOnly?: boolean;
  deliveryState?: NotificationDeliveryState;
  channel?: NotificationChannel;
  type?: string;
  limit?: number;
  offset?: number;
}

export interface UpdateDeliveryStateOptions {
  deliveredAt?: string | null;
  deliveryAttempts?: number;
  lastDeliveryError?: string | null;
  updatedAt?: string;
}

export interface NotificationRepository {
  create(input: CreateNotificationInput): NotificationRow;
  createIfNew(input: CreateNotificationIfNewInput): CreateNotificationIfNewResult;
  getById(id: number): NotificationRow | undefined;
  getByIdempotencyKey(idempotencyKey: string): NotificationRow | undefined;
  list(options?: ListNotificationsOptions): NotificationRow[];
  countUnread(): number;
  markRead(id: number, readAt?: string): NotificationRow | undefined;
  markAllRead(readAt?: string): number;
  setReadAt(id: number, readAt: string | null, updatedAt?: string): NotificationRow | undefined;
  updateDeliveryState(
    id: number,
    deliveryState: NotificationDeliveryState,
    options?: UpdateDeliveryStateOptions,
  ): NotificationRow | undefined;
  remove(id: number): boolean;
}

function notificationValues(input: CreateNotificationInput) {
  const now = nowIso();
  return {
    type: input.type,
    channel: input.channel ?? "in_app",
    payload: input.payload ?? null,
    listingId: input.listingId ?? null,
    changeEventId: input.changeEventId ?? null,
    savedSearchId: input.savedSearchId ?? null,
    readAt: input.readAt ?? null,
    deliveryState: input.deliveryState ?? "pending",
    deliveredAt: input.deliveredAt ?? null,
    idempotencyKey: input.idempotencyKey ?? null,
    deliveryAttempts: input.deliveryAttempts ?? 0,
    lastDeliveryError: input.lastDeliveryError ?? null,
    createdAt: input.createdAt ?? now,
    updatedAt: input.updatedAt ?? now,
  };
}

export function createNotificationRepository(db: CarTrackerDatabase): NotificationRepository {
  return {
    create(input) {
      const row = db.insert(notifications).values(notificationValues(input)).returning().get();
      if (!row) {
        throw new Error("Failed to create notification");
      }
      return row;
    },

    createIfNew(input) {
      if (input.idempotencyKey.length === 0) {
        throw new RangeError("idempotencyKey must not be empty");
      }
      const inserted = db
        .insert(notifications)
        .values(notificationValues(input))
        .onConflictDoNothing({ target: notifications.idempotencyKey })
        .returning()
        .get();
      if (inserted) {
        return { notification: inserted, inserted: true };
      }
      const existing = db
        .select()
        .from(notifications)
        .where(eq(notifications.idempotencyKey, input.idempotencyKey))
        .get();
      if (!existing) {
        throw new Error(
          `Notification with idempotency key ${input.idempotencyKey} was not found after conflict`,
        );
      }
      return { notification: existing, inserted: false };
    },

    getById(id) {
      return db.select().from(notifications).where(eq(notifications.id, id)).get();
    },

    getByIdempotencyKey(idempotencyKey) {
      return db
        .select()
        .from(notifications)
        .where(eq(notifications.idempotencyKey, idempotencyKey))
        .get();
    },

    list(options = {}) {
      const conditions: SQL[] = [];
      if (options.unreadOnly) conditions.push(isNull(notifications.readAt));
      if (options.deliveryState !== undefined) {
        conditions.push(eq(notifications.deliveryState, options.deliveryState));
      }
      if (options.channel !== undefined) {
        conditions.push(eq(notifications.channel, options.channel));
      }
      if (options.type !== undefined) {
        conditions.push(eq(notifications.type, options.type));
      }

      let query = db
        .select()
        .from(notifications)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(notifications.createdAt), desc(notifications.id))
        .$dynamic();
      if (options.limit !== undefined) {
        query = query.limit(options.limit);
      }
      if (options.offset !== undefined) {
        query = query.limit(options.limit ?? -1).offset(options.offset);
      }
      return query.all();
    },

    countUnread() {
      const rows = db
        .select({ id: notifications.id })
        .from(notifications)
        .where(isNull(notifications.readAt))
        .all();
      return rows.length;
    },

    markRead(id, readAt) {
      const timestamp = readAt ?? nowIso();
      return db
        .update(notifications)
        .set({ readAt: timestamp, updatedAt: timestamp })
        .where(eq(notifications.id, id))
        .returning()
        .get();
    },

    markAllRead(readAt) {
      const timestamp = readAt ?? nowIso();
      const rows = db
        .update(notifications)
        .set({ readAt: timestamp, updatedAt: timestamp })
        .where(isNull(notifications.readAt))
        .returning({ id: notifications.id })
        .all();
      return rows.length;
    },

    setReadAt(id, readAt, updatedAt) {
      return db
        .update(notifications)
        .set({ readAt, updatedAt: updatedAt ?? nowIso() })
        .where(eq(notifications.id, id))
        .returning()
        .get();
    },

    updateDeliveryState(id, deliveryState, options = {}) {
      const changes: Partial<typeof notifications.$inferInsert> = {
        deliveryState,
        updatedAt: options.updatedAt ?? nowIso(),
      };
      if (options.deliveredAt !== undefined) {
        changes.deliveredAt = options.deliveredAt;
      }
      if (options.deliveryAttempts !== undefined) {
        changes.deliveryAttempts = options.deliveryAttempts;
      }
      if (options.lastDeliveryError !== undefined) {
        changes.lastDeliveryError = options.lastDeliveryError;
      }
      return db
        .update(notifications)
        .set(changes)
        .where(eq(notifications.id, id))
        .returning()
        .get();
    },

    remove(id) {
      const row = db
        .delete(notifications)
        .where(eq(notifications.id, id))
        .returning({ id: notifications.id })
        .get();
      return row !== undefined;
    },
  };
}
