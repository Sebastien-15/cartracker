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
  createdAt?: string;
  updatedAt?: string;
}

export interface ListNotificationsOptions {
  unreadOnly?: boolean;
  deliveryState?: NotificationDeliveryState;
  type?: string;
  limit?: number;
  offset?: number;
}

export interface UpdateDeliveryStateOptions {
  deliveredAt?: string | null;
  updatedAt?: string;
}

export interface NotificationRepository {
  create(input: CreateNotificationInput): NotificationRow;
  getById(id: number): NotificationRow | undefined;
  list(options?: ListNotificationsOptions): NotificationRow[];
  markRead(id: number, readAt?: string): NotificationRow | undefined;
  setReadAt(id: number, readAt: string | null, updatedAt?: string): NotificationRow | undefined;
  updateDeliveryState(
    id: number,
    deliveryState: NotificationDeliveryState,
    options?: UpdateDeliveryStateOptions,
  ): NotificationRow | undefined;
  remove(id: number): boolean;
}

export function createNotificationRepository(db: CarTrackerDatabase): NotificationRepository {
  return {
    create(input) {
      const now = nowIso();
      const row = db
        .insert(notifications)
        .values({
          type: input.type,
          channel: input.channel ?? "in_app",
          payload: input.payload ?? null,
          listingId: input.listingId ?? null,
          changeEventId: input.changeEventId ?? null,
          savedSearchId: input.savedSearchId ?? null,
          readAt: input.readAt ?? null,
          deliveryState: input.deliveryState ?? "pending",
          deliveredAt: input.deliveredAt ?? null,
          createdAt: input.createdAt ?? now,
          updatedAt: input.updatedAt ?? now,
        })
        .returning()
        .get();
      if (!row) {
        throw new Error("Failed to create notification");
      }
      return row;
    },

    getById(id) {
      return db.select().from(notifications).where(eq(notifications.id, id)).get();
    },

    list(options = {}) {
      const conditions: SQL[] = [];
      if (options.unreadOnly) conditions.push(isNull(notifications.readAt));
      if (options.deliveryState !== undefined) {
        conditions.push(eq(notifications.deliveryState, options.deliveryState));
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

    markRead(id, readAt) {
      return db
        .update(notifications)
        .set({ readAt: readAt ?? nowIso(), updatedAt: nowIso() })
        .where(eq(notifications.id, id))
        .returning()
        .get();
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
