import { asc, eq } from "drizzle-orm";
import { type CarTrackerDatabase, savedSearches, type SavedSearchRow } from "../schema.js";
import type { SavedSearchCriteria } from "../types.js";
import { nowIso } from "./helpers.js";

export interface CreateSavedSearchInput {
  name: string;
  criteria: SavedSearchCriteria;
  createdAt?: string;
  updatedAt?: string;
}

export interface UpdateSavedSearchInput {
  name?: string;
  criteria?: SavedSearchCriteria;
  updatedAt?: string;
}

export interface SavedSearchRepository {
  create(input: CreateSavedSearchInput): SavedSearchRow;
  getById(id: number): SavedSearchRow | undefined;
  list(): SavedSearchRow[];
  update(id: number, input: UpdateSavedSearchInput): SavedSearchRow | undefined;
  remove(id: number): boolean;
}

export function createSavedSearchRepository(db: CarTrackerDatabase): SavedSearchRepository {
  return {
    create(input) {
      const now = nowIso();
      const row = db
        .insert(savedSearches)
        .values({
          name: input.name,
          criteria: input.criteria,
          createdAt: input.createdAt ?? now,
          updatedAt: input.updatedAt ?? now,
        })
        .returning()
        .get();
      if (!row) {
        throw new Error("Failed to create saved search");
      }
      return row;
    },

    getById(id) {
      return db.select().from(savedSearches).where(eq(savedSearches.id, id)).get();
    },

    list() {
      return db
        .select()
        .from(savedSearches)
        .orderBy(asc(savedSearches.createdAt), asc(savedSearches.id))
        .all();
    },

    update(id, input) {
      const changes: Partial<typeof savedSearches.$inferInsert> = {
        updatedAt: input.updatedAt ?? nowIso(),
      };
      if (input.name !== undefined) changes.name = input.name;
      if (input.criteria !== undefined) changes.criteria = input.criteria;
      return db
        .update(savedSearches)
        .set(changes)
        .where(eq(savedSearches.id, id))
        .returning()
        .get();
    },

    remove(id) {
      const row = db
        .delete(savedSearches)
        .where(eq(savedSearches.id, id))
        .returning({ id: savedSearches.id })
        .get();
      return row !== undefined;
    },
  };
}
