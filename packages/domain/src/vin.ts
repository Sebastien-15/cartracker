import { z } from "zod";

/**
 * TRANSIENT / REQUEST-SCOPED ONLY.
 *
 * VINs are never persisted: they must not appear in the database, logs, caches,
 * notifications, fixtures derived from real data, saved raw provider payloads, or any
 * normalized/persisted schema. This type exists only so in-memory display and
 * same-request duplicate matching can be typed explicitly. Do not embed a
 * `TransientVin` field in `normalizedListingSchema`, `vehicleSchema`, or any
 * persistence schema.
 */
export const transientVinSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-HJ-NPR-Z0-9]{17}$/, "VIN must be 17 characters excluding I, O, and Q");

export type TransientVin = z.infer<typeof transientVinSchema>;
