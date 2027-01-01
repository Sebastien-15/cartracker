import { asc, desc, eq, inArray } from "drizzle-orm";
import {
  type CarTrackerDatabase,
  listingChangeEvents,
  type ListingChangeEventRow,
} from "../schema.js";
import { nowIso } from "./helpers.js";

export interface InsertChangeEventInput {
  listingId: number;
  changeType: string;
  oldValue?: unknown;
  newValue?: unknown;
  detectedAt?: string;
  idempotencyKey: string;
}

export interface InsertChangeEventResult {
  event: ListingChangeEventRow;
  inserted: boolean;
}

export interface ListRecentChangeEventsOptions {
  changeTypes?: readonly string[];
  limit?: number;
}

export interface ChangeEventRepository {
  insertIfNew(input: InsertChangeEventInput): InsertChangeEventResult;
  getByIdempotencyKey(idempotencyKey: string): ListingChangeEventRow | undefined;
  listByListingId(listingId: number): ListingChangeEventRow[];
  /** Most recently detected first, optionally filtered to specific change types. */
  listRecent(options?: ListRecentChangeEventsOptions): ListingChangeEventRow[];
}

export function createChangeEventRepository(db: CarTrackerDatabase): ChangeEventRepository {
  return {
    insertIfNew(input) {
      if (input.idempotencyKey.length === 0) {
        throw new RangeError("idempotencyKey must not be empty");
      }
      const values = {
        listingId: input.listingId,
        changeType: input.changeType,
        oldValue: input.oldValue === undefined ? null : input.oldValue,
        newValue: input.newValue === undefined ? null : input.newValue,
        detectedAt: input.detectedAt ?? nowIso(),
        idempotencyKey: input.idempotencyKey,
      };

      const inserted = db
        .insert(listingChangeEvents)
        .values(values)
        .onConflictDoNothing({ target: listingChangeEvents.idempotencyKey })
        .returning()
        .get();
      if (inserted) {
        return { event: inserted, inserted: true };
      }

      const existing = db
        .select()
        .from(listingChangeEvents)
        .where(eq(listingChangeEvents.idempotencyKey, values.idempotencyKey))
        .get();
      if (!existing) {
        throw new Error(
          `Change event with idempotency key ${values.idempotencyKey} was not found after conflict`,
        );
      }
      return { event: existing, inserted: false };
    },

    getByIdempotencyKey(idempotencyKey) {
      return db
        .select()
        .from(listingChangeEvents)
        .where(eq(listingChangeEvents.idempotencyKey, idempotencyKey))
        .get();
    },

    listByListingId(listingId) {
      return db
        .select()
        .from(listingChangeEvents)
        .where(eq(listingChangeEvents.listingId, listingId))
        .orderBy(asc(listingChangeEvents.detectedAt), asc(listingChangeEvents.id))
        .all();
    },

    listRecent(options = {}) {
      const changeTypes = options.changeTypes;
      const where =
        changeTypes !== undefined && changeTypes.length > 0
          ? inArray(listingChangeEvents.changeType, [...changeTypes])
          : undefined;
      let query = db
        .select()
        .from(listingChangeEvents)
        .where(where)
        .orderBy(desc(listingChangeEvents.detectedAt), desc(listingChangeEvents.id))
        .$dynamic();
      if (options.limit !== undefined) {
        query = query.limit(options.limit);
      }
      return query.all();
    },
  };
}
