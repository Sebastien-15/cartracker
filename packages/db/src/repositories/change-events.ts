import { asc, eq } from "drizzle-orm";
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

export interface ChangeEventRepository {
  insertIfNew(input: InsertChangeEventInput): InsertChangeEventResult;
  getByIdempotencyKey(idempotencyKey: string): ListingChangeEventRow | undefined;
  listByListingId(listingId: number): ListingChangeEventRow[];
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
  };
}
