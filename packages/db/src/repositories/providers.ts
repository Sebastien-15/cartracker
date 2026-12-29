import { asc, eq } from "drizzle-orm";
import { type CarTrackerDatabase, providers, type ProviderRow } from "../schema.js";
import { assertValidProviderId, type JsonObject, type ProviderId } from "../types.js";
import { nowIso } from "./helpers.js";

export interface UpsertProviderInput {
  id: ProviderId;
  displayName: string;
  /** Defaults to `true` on both insert and conflict update (full registration snapshot). */
  enabled?: boolean;
  status?: string | null;
  metadata?: JsonObject | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface ListProvidersFilter {
  enabled?: boolean;
}

export interface SetProviderStatusOptions {
  metadata?: JsonObject | null;
  updatedAt?: string;
}

export interface ProviderRepository {
  upsert(input: UpsertProviderInput): ProviderRow;
  getById(id: ProviderId): ProviderRow | undefined;
  list(filter?: ListProvidersFilter): ProviderRow[];
  setEnabled(id: ProviderId, enabled: boolean, updatedAt?: string): ProviderRow | undefined;
  setStatus(
    id: ProviderId,
    status: string | null,
    options?: SetProviderStatusOptions,
  ): ProviderRow | undefined;
}

export function createProviderRepository(db: CarTrackerDatabase): ProviderRepository {
  return {
    upsert(input) {
      assertValidProviderId(input.id);
      const now = input.updatedAt ?? nowIso();
      const enabled = input.enabled ?? true;
      const status = input.status ?? null;
      const metadata = input.metadata ?? null;
      const row = db
        .insert(providers)
        .values({
          id: input.id,
          displayName: input.displayName,
          enabled,
          status,
          metadata,
          createdAt: input.createdAt ?? now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: providers.id,
          set: {
            displayName: input.displayName,
            enabled,
            status,
            metadata,
            updatedAt: now,
          },
        })
        .returning()
        .get();
      if (!row) {
        throw new Error(`Failed to upsert provider ${input.id}`);
      }
      return row;
    },

    getById(id) {
      return db.select().from(providers).where(eq(providers.id, id)).get();
    },

    list(filter = {}) {
      const query = db.select().from(providers).$dynamic();
      if (filter.enabled !== undefined) {
        return query.where(eq(providers.enabled, filter.enabled)).orderBy(asc(providers.id)).all();
      }
      return query.orderBy(asc(providers.id)).all();
    },

    setEnabled(id, enabled, updatedAt) {
      return db
        .update(providers)
        .set({ enabled, updatedAt: updatedAt ?? nowIso() })
        .where(eq(providers.id, id))
        .returning()
        .get();
    },

    setStatus(id, status, options = {}) {
      const changes: Partial<typeof providers.$inferInsert> = {
        status,
        updatedAt: options.updatedAt ?? nowIso(),
      };
      if (options.metadata !== undefined) {
        changes.metadata = options.metadata;
      }
      return db.update(providers).set(changes).where(eq(providers.id, id)).returning().get();
    },
  };
}
