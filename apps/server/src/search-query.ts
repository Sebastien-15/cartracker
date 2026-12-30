import { type SearchQuery, type ValidationDetail, searchQuerySchema } from "@cartracker/domain";
import { z } from "zod";
import { toValidationDetails } from "./validation.js";

const rawString = z.string();

function rawInteger(name: string) {
  return z
    .string()
    .trim()
    .regex(/^-?\d+$/, `${name} must be an integer`)
    .transform((value) => Number(value))
    .refine((value) => Number.isSafeInteger(value), `${name} must be a safe integer`);
}

function parseProviderIds(input: unknown): unknown {
  if (input === undefined) return undefined;
  const values = Array.isArray(input) ? input : [input];
  if (!values.every((value) => typeof value === "string")) return input;
  return values.flatMap((value) => value.split(",")).map((value) => value.trim());
}

const rawSearchQuerySchema = z
  .object({
    make: rawString.optional(),
    model: rawString.optional(),
    minYear: rawInteger("minYear").optional(),
    maxYear: rawInteger("maxYear").optional(),
    minPrice: rawInteger("minPrice").optional(),
    maxPrice: rawInteger("maxPrice").optional(),
    maxMileage: rawInteger("maxMileage").optional(),
    condition: rawString.optional(),
    transmission: rawString.optional(),
    drivetrain: rawString.optional(),
    fuelType: rawString.optional(),
    bodyStyle: rawString.optional(),
    exteriorColor: rawString.optional(),
    interiorColor: rawString.optional(),
    city: rawString.optional(),
    state: rawString.optional(),
    postalCode: rawString.optional(),
    radiusMiles: rawInteger("radiusMiles").optional(),
    providerIds: z.preprocess(parseProviderIds, z.array(z.string()).optional()),
    sort: rawString.optional(),
    page: rawInteger("page").optional(),
    limit: rawInteger("limit").optional(),
  })
  .strict();

const FILTER_KEYS = [
  "make",
  "model",
  "minYear",
  "maxYear",
  "minPrice",
  "maxPrice",
  "maxMileage",
  "condition",
  "transmission",
  "drivetrain",
  "fuelType",
  "bodyStyle",
  "exteriorColor",
  "interiorColor",
  "providerIds",
  "radiusMiles",
  "sort",
  "page",
  "limit",
] as const;

export type ParsedSearchQuery =
  { success: true; query: SearchQuery } | { success: false; details: ValidationDetail[] };

/**
 * Convert Fastify's raw query-string object into the validated domain search
 * query. Unknown parameters, repeated scalar parameters, and non-integer numeric
 * strings are rejected rather than silently coerced.
 */
export function parseSearchRequestQuery(input: unknown): ParsedSearchQuery {
  const rawResult = rawSearchQuerySchema.safeParse(input);
  if (!rawResult.success) {
    return { success: false, details: toValidationDetails(rawResult.error.issues) };
  }
  const raw = rawResult.data;
  const candidate: Record<string, unknown> = {};
  for (const key of FILTER_KEYS) {
    const value = raw[key];
    if (value !== undefined) candidate[key] = value;
  }
  if (raw.city !== undefined || raw.state !== undefined || raw.postalCode !== undefined) {
    const location: Record<string, string> = {};
    if (raw.city !== undefined) location.city = raw.city;
    if (raw.state !== undefined) location.state = raw.state;
    if (raw.postalCode !== undefined) location.postalCode = raw.postalCode;
    candidate.location = location;
  }
  const parsed = searchQuerySchema.safeParse(candidate);
  if (!parsed.success) {
    return { success: false, details: toValidationDetails(parsed.error.issues) };
  }
  return { success: true, query: parsed.data };
}
