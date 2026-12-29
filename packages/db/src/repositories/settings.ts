import { eq } from "drizzle-orm";
import { type CarTrackerDatabase, type SettingsRow, settings } from "../schema.js";
import type { SettingsPreferences } from "../types.js";
import { nowIso } from "./helpers.js";

export interface SaveSettingsOptions {
  createdAt?: string;
  updatedAt?: string;
}

export interface SettingsRepository {
  get(): SettingsRow | undefined;
  save(preferences: SettingsPreferences, options?: SaveSettingsOptions): SettingsRow;
}

export function createSettingsRepository(db: CarTrackerDatabase): SettingsRepository {
  return {
    get() {
      return db.select().from(settings).where(eq(settings.id, 1)).get();
    },

    save(preferences, options = {}) {
      const now = nowIso();
      const row = db
        .insert(settings)
        .values({
          id: 1,
          preferences,
          createdAt: options.createdAt ?? now,
          updatedAt: options.updatedAt ?? now,
        })
        .onConflictDoUpdate({
          target: settings.id,
          set: {
            preferences,
            updatedAt: options.updatedAt ?? now,
          },
        })
        .returning()
        .get();
      if (!row) {
        throw new Error("Failed to save settings");
      }
      return row;
    },
  };
}
