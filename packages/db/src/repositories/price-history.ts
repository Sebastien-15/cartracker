import { asc, eq } from "drizzle-orm";
import {
  type CarTrackerDatabase,
  listingPriceHistory,
  type ListingPriceHistoryRow,
} from "../schema.js";
import { nowIso } from "./helpers.js";

export interface AppendPriceObservationInput {
  listingId: number;
  priceCents: number;
  observedAt?: string;
  /** Optional retry-safe key; repeated inserts with the same key return the original row. */
  idempotencyKey?: string | null;
}

export interface PriceHistoryRepository {
  append(input: AppendPriceObservationInput): ListingPriceHistoryRow;
  getByIdempotencyKey(idempotencyKey: string): ListingPriceHistoryRow | undefined;
  listByListingId(listingId: number): ListingPriceHistoryRow[];
}

export function createPriceHistoryRepository(db: CarTrackerDatabase): PriceHistoryRepository {
  return {
    append(input) {
      const values = {
        listingId: input.listingId,
        priceCents: input.priceCents,
        observedAt: input.observedAt ?? nowIso(),
        idempotencyKey: input.idempotencyKey ?? null,
      };

      if (values.idempotencyKey === null) {
        const row = db.insert(listingPriceHistory).values(values).returning().get();
        if (!row) {
          throw new Error("Failed to append price observation");
        }
        return row;
      }

      const inserted = db
        .insert(listingPriceHistory)
        .values(values)
        .onConflictDoNothing({ target: listingPriceHistory.idempotencyKey })
        .returning()
        .get();
      if (inserted) {
        return inserted;
      }

      const existing = db
        .select()
        .from(listingPriceHistory)
        .where(eq(listingPriceHistory.idempotencyKey, values.idempotencyKey))
        .get();
      if (!existing) {
        throw new Error(
          `Price observation with idempotency key ${values.idempotencyKey} was not found after conflict`,
        );
      }
      return existing;
    },

    getByIdempotencyKey(idempotencyKey) {
      return db
        .select()
        .from(listingPriceHistory)
        .where(eq(listingPriceHistory.idempotencyKey, idempotencyKey))
        .get();
    },

    listByListingId(listingId) {
      return db
        .select()
        .from(listingPriceHistory)
        .where(eq(listingPriceHistory.listingId, listingId))
        .orderBy(asc(listingPriceHistory.observedAt), asc(listingPriceHistory.id))
        .all();
    },
  };
}
