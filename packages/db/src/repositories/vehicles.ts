import { and, asc, eq, gte, lte, type SQL } from "drizzle-orm";
import { type CarTrackerDatabase, vehicles, type VehicleRow } from "../schema.js";
import { nowIso } from "./helpers.js";

export interface CreateVehicleInput {
  year?: number | null;
  make?: string | null;
  model?: string | null;
  trim?: string | null;
  bodyStyle?: string | null;
  transmission?: string | null;
  drivetrain?: string | null;
  fuelType?: string | null;
  engine?: string | null;
  exteriorColor?: string | null;
  interiorColor?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export type UpdateVehicleInput = Omit<CreateVehicleInput, "createdAt">;

export interface VehicleFilters {
  make?: string;
  model?: string;
  yearMin?: number;
  yearMax?: number;
  bodyStyle?: string;
  transmission?: string;
  drivetrain?: string;
  fuelType?: string;
  exteriorColor?: string;
  interiorColor?: string;
  limit?: number;
  offset?: number;
}

export interface VehicleRepository {
  create(input?: CreateVehicleInput): VehicleRow;
  getById(id: number): VehicleRow | undefined;
  list(filters?: VehicleFilters): VehicleRow[];
  update(id: number, input: UpdateVehicleInput): VehicleRow | undefined;
  remove(id: number): boolean;
}

export function createVehicleRepository(db: CarTrackerDatabase): VehicleRepository {
  return {
    create(input = {}) {
      const now = nowIso();
      const row = db
        .insert(vehicles)
        .values({
          year: input.year ?? null,
          make: input.make ?? null,
          model: input.model ?? null,
          trim: input.trim ?? null,
          bodyStyle: input.bodyStyle ?? null,
          transmission: input.transmission ?? null,
          drivetrain: input.drivetrain ?? null,
          fuelType: input.fuelType ?? null,
          engine: input.engine ?? null,
          exteriorColor: input.exteriorColor ?? null,
          interiorColor: input.interiorColor ?? null,
          createdAt: input.createdAt ?? now,
          updatedAt: input.updatedAt ?? now,
        })
        .returning()
        .get();
      if (!row) {
        throw new Error("Failed to create vehicle");
      }
      return row;
    },

    getById(id) {
      return db.select().from(vehicles).where(eq(vehicles.id, id)).get();
    },

    list(filters = {}) {
      const conditions: SQL[] = [];
      if (filters.make !== undefined) conditions.push(eq(vehicles.make, filters.make));
      if (filters.model !== undefined) conditions.push(eq(vehicles.model, filters.model));
      if (filters.yearMin !== undefined) conditions.push(gte(vehicles.year, filters.yearMin));
      if (filters.yearMax !== undefined) conditions.push(lte(vehicles.year, filters.yearMax));
      if (filters.bodyStyle !== undefined) {
        conditions.push(eq(vehicles.bodyStyle, filters.bodyStyle));
      }
      if (filters.transmission !== undefined) {
        conditions.push(eq(vehicles.transmission, filters.transmission));
      }
      if (filters.drivetrain !== undefined) {
        conditions.push(eq(vehicles.drivetrain, filters.drivetrain));
      }
      if (filters.fuelType !== undefined) {
        conditions.push(eq(vehicles.fuelType, filters.fuelType));
      }
      if (filters.exteriorColor !== undefined) {
        conditions.push(eq(vehicles.exteriorColor, filters.exteriorColor));
      }
      if (filters.interiorColor !== undefined) {
        conditions.push(eq(vehicles.interiorColor, filters.interiorColor));
      }

      let query = db
        .select()
        .from(vehicles)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(asc(vehicles.id))
        .$dynamic();
      if (filters.limit !== undefined) {
        query = query.limit(filters.limit);
      }
      if (filters.offset !== undefined) {
        query = query.limit(filters.limit ?? -1).offset(filters.offset);
      }
      return query.all();
    },

    update(id, input) {
      const changes: Partial<typeof vehicles.$inferInsert> = {
        updatedAt: input.updatedAt ?? nowIso(),
      };
      if (input.year !== undefined) changes.year = input.year;
      if (input.make !== undefined) changes.make = input.make;
      if (input.model !== undefined) changes.model = input.model;
      if (input.trim !== undefined) changes.trim = input.trim;
      if (input.bodyStyle !== undefined) changes.bodyStyle = input.bodyStyle;
      if (input.transmission !== undefined) changes.transmission = input.transmission;
      if (input.drivetrain !== undefined) changes.drivetrain = input.drivetrain;
      if (input.fuelType !== undefined) changes.fuelType = input.fuelType;
      if (input.engine !== undefined) changes.engine = input.engine;
      if (input.exteriorColor !== undefined) changes.exteriorColor = input.exteriorColor;
      if (input.interiorColor !== undefined) changes.interiorColor = input.interiorColor;
      return db.update(vehicles).set(changes).where(eq(vehicles.id, id)).returning().get();
    },

    remove(id) {
      const row = db
        .delete(vehicles)
        .where(eq(vehicles.id, id))
        .returning({ id: vehicles.id })
        .get();
      return row !== undefined;
    },
  };
}
