import { desc, eq } from "drizzle-orm";
import {
  type CarTrackerDatabase,
  recentlyViewedListings,
  type RecentlyViewedListingRow,
} from "../schema.js";
import { nowIso } from "./helpers.js";

export interface RecordRecentlyViewedInput {
  listingId: number;
  viewedAt?: string;
}

export interface RecentlyViewedRepository {
  /** Insert or bump a listing's viewed timestamp; one row per listing. */
  record(input: RecordRecentlyViewedInput): RecentlyViewedListingRow;
  getByListingId(listingId: number): RecentlyViewedListingRow | undefined;
  /** Most recently viewed first. */
  list(limit?: number): RecentlyViewedListingRow[];
}

export function createRecentlyViewedRepository(db: CarTrackerDatabase): RecentlyViewedRepository {
  return {
    record(input) {
      const viewedAt = input.viewedAt ?? nowIso();
      const row = db
        .insert(recentlyViewedListings)
        .values({ listingId: input.listingId, viewedAt })
        .onConflictDoUpdate({
          target: recentlyViewedListings.listingId,
          set: { viewedAt },
        })
        .returning()
        .get();
      if (!row) {
        throw new Error(`Failed to record recently viewed listing ${input.listingId}`);
      }
      return row;
    },

    getByListingId(listingId) {
      return db
        .select()
        .from(recentlyViewedListings)
        .where(eq(recentlyViewedListings.listingId, listingId))
        .get();
    },

    list(limit) {
      let query = db
        .select()
        .from(recentlyViewedListings)
        .orderBy(desc(recentlyViewedListings.viewedAt), desc(recentlyViewedListings.id))
        .$dynamic();
      if (limit !== undefined) {
        query = query.limit(limit);
      }
      return query.all();
    },
  };
}
