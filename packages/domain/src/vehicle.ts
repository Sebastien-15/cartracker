import { z } from "zod";
import {
  bodyStyleSchema,
  conditionSchema,
  drivetrainSchema,
  fuelTypeSchema,
  transmissionSchema,
} from "./enums.js";
import {
  engineSchema,
  entityIdSchema,
  exteriorColorSchema,
  interiorColorSchema,
  nullableMakeSchema,
  nullableModelSchema,
  trimSchema,
  vehicleYearSchema,
} from "./primitives.js";

/**
 * Physical vehicle attributes shared by normalized listings and persisted vehicles.
 * Missing attributes are `null`; no field defaults to empty strings or numeric zero.
 */
export const vehicleSpecFields = {
  year: vehicleYearSchema.nullable().default(null),
  make: nullableMakeSchema,
  model: nullableModelSchema,
  trim: trimSchema,
  exteriorColor: exteriorColorSchema,
  interiorColor: interiorColorSchema,
  transmission: transmissionSchema.nullable().default(null),
  drivetrain: drivetrainSchema.nullable().default(null),
  fuelType: fuelTypeSchema.nullable().default(null),
  engine: engineSchema,
  bodyStyle: bodyStyleSchema.nullable().default(null),
  condition: conditionSchema.nullable().default(null),
} as const;

export const vehicleSpecSchema = z.object(vehicleSpecFields);

export type VehicleSpec = z.infer<typeof vehicleSpecSchema>;

/**
 * Canonical physical vehicle record. Listings reference a vehicle; vehicles do not
 * carry listing-specific price/mileage/seller data and never carry a VIN.
 */
export const vehicleSchema = vehicleSpecSchema.extend({
  id: entityIdSchema,
});

export type Vehicle = z.infer<typeof vehicleSchema>;
