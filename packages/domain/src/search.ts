import { z } from "zod";
import {
  searchBodyStyleSchema,
  searchConditionSchema,
  searchDrivetrainSchema,
  searchFuelTypeSchema,
  searchTransmissionSchema,
} from "./enums.js";
import {
  mileageSchema,
  priceCentsSchema,
  searchLocationSchema,
  searchTextFilterSchema,
  vehicleYearSchema,
} from "./primitives.js";
import { providerIdSchema } from "./provider.js";

/** Radius bounds and default for US search (miles). */
export const MIN_SEARCH_RADIUS_MILES = 1;
export const MAX_SEARCH_RADIUS_MILES = 500;
export const DEFAULT_SEARCH_RADIUS_MILES = 50;

/** Pagination bounds and defaults for search results. */
export const MIN_SEARCH_PAGE = 1;
export const MAX_SEARCH_PAGE = 100_000;
export const DEFAULT_SEARCH_PAGE = 1;
export const MIN_SEARCH_LIMIT = 1;
export const MAX_SEARCH_LIMIT = 100;
export const DEFAULT_SEARCH_LIMIT = 20;

export const searchRadiusMilesSchema = z
  .number()
  .int()
  .min(MIN_SEARCH_RADIUS_MILES)
  .max(MAX_SEARCH_RADIUS_MILES);

export const searchPageSchema = z.number().int().min(MIN_SEARCH_PAGE).max(MAX_SEARCH_PAGE);
export const searchLimitSchema = z.number().int().min(MIN_SEARCH_LIMIT).max(MAX_SEARCH_LIMIT);

/**
 * Sort options for search results. `date_listed_*` orders by a listing's
 * `dateFirstObserved` because CarTracker does not store a provider "posted date"
 * field. Distance ordering applies only to listings with resolvable coordinates.
 */
export const SEARCH_SORT_VALUES = [
  "price_asc",
  "price_desc",
  "mileage_asc",
  "mileage_desc",
  "year_asc",
  "year_desc",
  "date_listed_desc",
  "date_listed_asc",
  "distance_asc",
  "distance_desc",
] as const;

export const searchSortSchema = z.enum(SEARCH_SORT_VALUES);
export type SearchSort = z.infer<typeof searchSortSchema>;
export const DEFAULT_SEARCH_SORT: SearchSort = "date_listed_desc";

export const searchPaginationSchema = z.object({
  page: searchPageSchema.default(DEFAULT_SEARCH_PAGE),
  limit: searchLimitSchema.default(DEFAULT_SEARCH_LIMIT),
});
export type SearchPagination = z.infer<typeof searchPaginationSchema>;

const searchFilterFields = {
  /** Case-insensitive partial match against listing make. */
  make: searchTextFilterSchema.optional(),
  /** Case-insensitive partial match against listing model. */
  model: searchTextFilterSchema.optional(),
  /** Inclusive lower model-year bound. */
  minYear: vehicleYearSchema.optional(),
  /** Inclusive upper model-year bound. */
  maxYear: vehicleYearSchema.optional(),
  /** Inclusive lower price bound in integer USD cents. */
  minPrice: priceCentsSchema.optional(),
  /** Inclusive upper price bound in integer USD cents. */
  maxPrice: priceCentsSchema.optional(),
  /** Inclusive maximum mileage in whole miles. */
  maxMileage: mileageSchema.optional(),
  condition: searchConditionSchema.optional(),
  transmission: searchTransmissionSchema.optional(),
  drivetrain: searchDrivetrainSchema.optional(),
  fuelType: searchFuelTypeSchema.optional(),
  bodyStyle: searchBodyStyleSchema.optional(),
  /** Case-insensitive partial match against listing exterior color. */
  exteriorColor: searchTextFilterSchema.optional(),
  /** Case-insensitive partial match against listing interior color. */
  interiorColor: searchTextFilterSchema.optional(),
  /** US location (ZIP, state, and/or city) used with `radiusMiles`. */
  location: searchLocationSchema.optional(),
  /** Radius around the resolved US location in miles. */
  radiusMiles: searchRadiusMilesSchema.default(DEFAULT_SEARCH_RADIUS_MILES),
  /** Restrict results to one or more provider IDs (listing sources). */
  providerIds: z.array(providerIdSchema).min(1).max(50).optional(),
} as const;

type RangeCheckValue = {
  minYear?: number | undefined;
  maxYear?: number | undefined;
  minPrice?: number | undefined;
  maxPrice?: number | undefined;
};

function addRangeIssues(value: RangeCheckValue, ctx: z.RefinementCtx): void {
  if (value.minYear !== undefined && value.maxYear !== undefined && value.minYear > value.maxYear) {
    ctx.addIssue({
      code: "custom",
      message: "minYear must be less than or equal to maxYear",
      path: ["maxYear"],
    });
  }
  if (
    value.minPrice !== undefined &&
    value.maxPrice !== undefined &&
    value.minPrice > value.maxPrice
  ) {
    ctx.addIssue({
      code: "custom",
      message: "minPrice must be less than or equal to maxPrice",
      path: ["maxPrice"],
    });
  }
}

/**
 * Validated search filters. Text filters are trimmed and use case-insensitive
 * partial matching. Ranges are inclusive and inverted ranges are rejected.
 */
export const searchFiltersSchema = z.object(searchFilterFields).superRefine(addRangeIssues);

export type SearchFilters = z.infer<typeof searchFiltersSchema>;

/**
 * Complete search request: filters plus sort and page/limit pagination. API and core
 * layers can use this as the single shared request contract.
 */
export const searchQuerySchema = z
  .object({
    ...searchFilterFields,
    sort: searchSortSchema.default(DEFAULT_SEARCH_SORT),
    page: searchPageSchema.default(DEFAULT_SEARCH_PAGE),
    limit: searchLimitSchema.default(DEFAULT_SEARCH_LIMIT),
  })
  .superRefine(addRangeIssues);

export type SearchQuery = z.infer<typeof searchQuerySchema>;
