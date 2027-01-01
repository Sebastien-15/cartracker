import { asc, eq } from "drizzle-orm";
import { type CarTrackerDatabase, trackedVehicles, type TrackedVehicleRow } from "../schema.js";
import type { TrackingStatus } from "../types.js";
import { nowIso } from "./helpers.js";

export interface AddTrackedVehicleInput {
  vehicleId: number;
  listingId?: number | null;
  notes?: string | null;
  status?: TrackingStatus;
  createdAt?: string;
  updatedAt?: string;
}

export interface UpdateTrackedVehicleInput {
  listingId?: number | null;
  notes?: string | null;
  status?: TrackingStatus;
  updatedAt?: string;
}

export interface TrackedVehicleRepository {
  add(input: AddTrackedVehicleInput): TrackedVehicleRow;
  getById(id: number): TrackedVehicleRow | undefined;
  list(): TrackedVehicleRow[];
  listByVehicleId(vehicleId: number): TrackedVehicleRow[];
  listByListingId(listingId: number): TrackedVehicleRow[];
  update(id: number, input: UpdateTrackedVehicleInput): TrackedVehicleRow | undefined;
  remove(id: number): boolean;
}

export function createTrackedVehicleRepository(db: CarTrackerDatabase): TrackedVehicleRepository {
  return {
    add(input) {
      const now = nowIso();
      const row = db
        .insert(trackedVehicles)
        .values({
          vehicleId: input.vehicleId,
          listingId: input.listingId ?? null,
          notes: input.notes ?? null,
          status: input.status ?? "Interested",
          createdAt: input.createdAt ?? now,
          updatedAt: input.updatedAt ?? now,
        })
        .returning()
        .get();
      if (!row) {
        throw new Error("Failed to add tracked vehicle");
      }
      return row;
    },

    getById(id) {
      return db.select().from(trackedVehicles).where(eq(trackedVehicles.id, id)).get();
    },

    list() {
      return db
        .select()
        .from(trackedVehicles)
        .orderBy(asc(trackedVehicles.createdAt), asc(trackedVehicles.id))
        .all();
    },

    listByVehicleId(vehicleId) {
      return db
        .select()
        .from(trackedVehicles)
        .where(eq(trackedVehicles.vehicleId, vehicleId))
        .orderBy(asc(trackedVehicles.id))
        .all();
    },

    listByListingId(listingId) {
      return db
        .select()
        .from(trackedVehicles)
        .where(eq(trackedVehicles.listingId, listingId))
        .orderBy(asc(trackedVehicles.id))
        .all();
    },

    update(id, input) {
      const changes: Partial<typeof trackedVehicles.$inferInsert> = {
        updatedAt: input.updatedAt ?? nowIso(),
      };
      if (input.listingId !== undefined) changes.listingId = input.listingId;
      if (input.notes !== undefined) changes.notes = input.notes;
      if (input.status !== undefined) changes.status = input.status;
      return db
        .update(trackedVehicles)
        .set(changes)
        .where(eq(trackedVehicles.id, id))
        .returning()
        .get();
    },

    remove(id) {
      const row = db
        .delete(trackedVehicles)
        .where(eq(trackedVehicles.id, id))
        .returning({ id: trackedVehicles.id })
        .get();
      return row !== undefined;
    },
  };
}
