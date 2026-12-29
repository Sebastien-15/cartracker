import { z } from "zod";

/**
 * Normalizes provider enum strings into a canonical token for lookup. This accepts
 * common punctuation/casing differences (for example "Certified Pre-Owned" and
 * "certified_pre_owned" both become "certified_pre_owned").
 */
function normalizeEnumToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[\s\-/]+/g, "_")
    .replace(/_+/g, "_");
}

/**
 * Builds a tolerant enum schema for normalized records: canonical values pass
 * through, known provider aliases map to a canonical value, and any other string maps
 * to `unknownValue` instead of throwing. Non-string input is still rejected.
 */
function tolerantEnumSchema<const T extends readonly [string, ...string[]]>(
  values: T,
  aliases: Readonly<Record<string, T[number]>>,
  unknownValue: T[number],
) {
  const strictSchema = z.enum(values);
  return z.preprocess((input: unknown) => {
    if (typeof input !== "string") return input;
    const token = normalizeEnumToken(input);
    if ((values as readonly string[]).includes(token)) return token;
    return aliases[token] ?? unknownValue;
  }, strictSchema);
}

export const CONDITION_VALUES = ["new", "used", "certified_used", "unknown"] as const;
export const conditionSchema = tolerantEnumSchema(
  CONDITION_VALUES,
  {
    certified: "certified_used",
    certified_pre_owned: "certified_used",
    certified_preowned: "certified_used",
    cpo: "certified_used",
    pre_owned: "used",
  },
  "unknown",
);
export type Condition = z.infer<typeof conditionSchema>;

export const TRANSMISSION_VALUES = [
  "automatic",
  "manual",
  "cvt",
  "dual_clutch",
  "single_speed",
  "unknown",
] as const;
export const transmissionSchema = tolerantEnumSchema(
  TRANSMISSION_VALUES,
  {
    auto: "automatic",
    automatic_transmission: "automatic",
    manual_transmission: "manual",
    stick: "manual",
    stick_shift: "manual",
    continuously_variable: "cvt",
    continuously_variable_transmission: "cvt",
    variable: "cvt",
    dct: "dual_clutch",
    dual_clutch_transmission: "dual_clutch",
    dualclutch: "dual_clutch",
    single_speed_transmission: "single_speed",
    single_speed_reduction_gear: "single_speed",
  },
  "unknown",
);
export type Transmission = z.infer<typeof transmissionSchema>;

export const DRIVETRAIN_VALUES = ["fwd", "rwd", "awd", "4wd", "unknown"] as const;
export const drivetrainSchema = tolerantEnumSchema(
  DRIVETRAIN_VALUES,
  {
    front_wheel_drive: "fwd",
    front_wheel: "fwd",
    rear_wheel_drive: "rwd",
    rear_wheel: "rwd",
    all_wheel_drive: "awd",
    all_wheel: "awd",
    four_wheel_drive: "4wd",
    four_wheel: "4wd",
    four_by_four: "4wd",
    "4x4": "4wd",
    "4_wheel_drive": "4wd",
  },
  "unknown",
);
export type Drivetrain = z.infer<typeof drivetrainSchema>;

export const FUEL_TYPE_VALUES = [
  "gasoline",
  "diesel",
  "hybrid",
  "plug_in_hybrid",
  "electric",
  "flex_fuel",
  "hydrogen",
  "natural_gas",
  "unknown",
] as const;
export const fuelTypeSchema = tolerantEnumSchema(
  FUEL_TYPE_VALUES,
  {
    gas: "gasoline",
    petrol: "gasoline",
    gasoline_fuel: "gasoline",
    diesel_fuel: "diesel",
    hybrid_electric: "hybrid",
    phev: "plug_in_hybrid",
    plug_in: "plug_in_hybrid",
    plugin: "plug_in_hybrid",
    plugin_hybrid: "plug_in_hybrid",
    plug_in_hybrid_electric: "plug_in_hybrid",
    ev: "electric",
    bev: "electric",
    battery_electric: "electric",
    electric_vehicle: "electric",
    battery_electric_vehicle: "electric",
    flex: "flex_fuel",
    flexible_fuel: "flex_fuel",
    e85: "flex_fuel",
    hydrogen_fuel_cell: "hydrogen",
    fuel_cell: "hydrogen",
    cng: "natural_gas",
    compressed_natural_gas: "natural_gas",
    natural_gas_vehicle: "natural_gas",
  },
  "unknown",
);
export type FuelType = z.infer<typeof fuelTypeSchema>;

export const BODY_STYLE_VALUES = [
  "sedan",
  "coupe",
  "hatchback",
  "suv",
  "crossover",
  "truck",
  "van",
  "minivan",
  "wagon",
  "convertible",
  "roadster",
  "unknown",
] as const;
export const bodyStyleSchema = tolerantEnumSchema(
  BODY_STYLE_VALUES,
  {
    saloon: "sedan",
    sport_utility_vehicle: "suv",
    sport_utility: "suv",
    crossover_suv: "crossover",
    cuv: "crossover",
    pickup: "truck",
    pickup_truck: "truck",
    cargo_van: "van",
    passenger_van: "van",
    mini_van: "minivan",
    estate: "wagon",
    estate_car: "wagon",
    station_wagon: "wagon",
    cabriolet: "convertible",
  },
  "unknown",
);
export type BodyStyle = z.infer<typeof bodyStyleSchema>;

export const LISTING_STATUS_VALUES = [
  "active",
  "pending",
  "sold",
  "removed",
  "unavailable",
  "unknown",
] as const;
export const listingStatusSchema = tolerantEnumSchema(
  LISTING_STATUS_VALUES,
  {
    available: "active",
    for_sale: "active",
    listed: "active",
    live: "active",
    pending_sale: "pending",
    sale_pending: "pending",
    under_contract: "pending",
    sold_listing: "sold",
    deleted: "removed",
    expired: "removed",
    off_market: "removed",
    taken_down: "removed",
    not_available: "unavailable",
    inactive: "unavailable",
  },
  "unknown",
);
export type ListingStatus = z.infer<typeof listingStatusSchema>;

/**
 * Strict enum schemas for search filters and API input. Unlike the tolerant schemas
 * used when normalizing provider records, unknown or misspelled filter values are
 * rejected so callers get validation errors instead of silent matches.
 */
export const searchConditionSchema = z.enum(CONDITION_VALUES);
export const searchTransmissionSchema = z.enum(TRANSMISSION_VALUES);
export const searchDrivetrainSchema = z.enum(DRIVETRAIN_VALUES);
export const searchFuelTypeSchema = z.enum(FUEL_TYPE_VALUES);
export const searchBodyStyleSchema = z.enum(BODY_STYLE_VALUES);
export const searchListingStatusSchema = z.enum(LISTING_STATUS_VALUES);
