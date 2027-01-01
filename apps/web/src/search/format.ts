import type {
  BodyStyle,
  ComparisonFormat,
  Condition,
  Drivetrain,
  FuelType,
  SearchListingResponse,
  SearchSort,
  TrackingStatus,
  Transmission,
  UsLocation,
} from "@cartracker/domain";
import {
  BODY_STYLE_VALUES,
  CONDITION_VALUES,
  DRIVETRAIN_VALUES,
  FUEL_TYPE_VALUES,
  TRANSMISSION_VALUES,
} from "@cartracker/domain";

export const NOT_SPECIFIED = "Not specified";

export const CONDITION_LABELS: Record<Condition, string> = {
  new: "New",
  used: "Used",
  certified_used: "Certified used",
  unknown: NOT_SPECIFIED,
};

export const TRANSMISSION_LABELS: Record<Transmission, string> = {
  automatic: "Automatic",
  manual: "Manual",
  cvt: "CVT",
  dual_clutch: "Dual-clutch",
  single_speed: "Single-speed",
  unknown: NOT_SPECIFIED,
};

export const DRIVETRAIN_LABELS: Record<Drivetrain, string> = {
  fwd: "FWD",
  rwd: "RWD",
  awd: "AWD",
  "4wd": "4WD",
  unknown: NOT_SPECIFIED,
};

export const FUEL_TYPE_LABELS: Record<FuelType, string> = {
  gasoline: "Gasoline",
  diesel: "Diesel",
  hybrid: "Hybrid",
  plug_in_hybrid: "Plug-in hybrid",
  electric: "Electric",
  flex_fuel: "Flex fuel",
  hydrogen: "Hydrogen",
  natural_gas: "Natural gas",
  unknown: NOT_SPECIFIED,
};

export const BODY_STYLE_LABELS: Record<BodyStyle, string> = {
  sedan: "Sedan",
  coupe: "Coupe",
  hatchback: "Hatchback",
  suv: "SUV",
  crossover: "Crossover",
  truck: "Truck",
  van: "Van",
  minivan: "Minivan",
  wagon: "Wagon",
  convertible: "Convertible",
  roadster: "Roadster",
  unknown: NOT_SPECIFIED,
};

export const SORT_LABELS: Record<SearchSort, string> = {
  date_listed_desc: "Newest listed",
  date_listed_asc: "Oldest listed",
  price_asc: "Price: low to high",
  price_desc: "Price: high to low",
  mileage_asc: "Mileage: low to high",
  mileage_desc: "Mileage: high to low",
  year_desc: "Year: newest first",
  year_asc: "Year: oldest first",
  distance_asc: "Distance: nearest first",
  distance_desc: "Distance: farthest first",
};

export {
  BODY_STYLE_VALUES,
  CONDITION_VALUES,
  DRIVETRAIN_VALUES,
  FUEL_TYPE_VALUES,
  TRANSMISSION_VALUES,
};

const numberFormatter = new Intl.NumberFormat("en-US");

function isMissingText(value: string | null | undefined): value is null | undefined {
  return value === null || value === undefined || value.trim() === "";
}

/** Returns `value` or `"Not specified"` for missing/blank listing fields. */
export function displayText(value: string | null | undefined): string {
  return isMissingText(value) ? NOT_SPECIFIED : value;
}

/** Formats integer USD cents; `0` is an explicit price, while `null` is unknown. */
export function formatPrice(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return NOT_SPECIFIED;
  const hasCents = cents % 100 !== 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

/** Formats whole miles; `0` is a valid mileage, while `null` is unknown. */
export function formatMileage(miles: number | null | undefined): string {
  if (miles === null || miles === undefined) return NOT_SPECIFIED;
  return `${numberFormatter.format(miles)} mi`;
}

export function formatDistance(distanceMiles: number | null | undefined): string {
  if (distanceMiles === null || distanceMiles === undefined) return NOT_SPECIFIED;
  if (distanceMiles >= 100) return `${numberFormatter.format(Math.round(distanceMiles))} mi`;
  return `${distanceMiles.toFixed(1)} mi`;
}

export function formatLocation(location: UsLocation | null | undefined): string {
  if (!location) return NOT_SPECIFIED;
  const cityState = [location.city, location.state]
    .filter((part): part is string => part !== null && part.trim() !== "")
    .join(", ");
  if (cityState && location.postalCode) return `${cityState} ${location.postalCode}`;
  if (cityState) return cityState;
  if (location.postalCode) return `ZIP ${location.postalCode}`;
  return NOT_SPECIFIED;
}

export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) return NOT_SPECIFIED;
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return NOT_SPECIFIED;
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(date);
}

export function formatDateTime(isoDate: string | null | undefined): string {
  if (!isoDate) return NOT_SPECIFIED;
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return NOT_SPECIFIED;
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date);
}

export function formatChangeType(changeType: string): string {
  const words = changeType.split(/[_-]+/).filter((word) => word.length > 0);
  if (words.length === 0) return changeType;
  const label = words.join(" ");
  return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}

const STORED_LISTING_STATUS_LABELS: Record<string, string> = {
  active: "Active",
  unavailable: "Unavailable",
  sold: "Sold",
  removed: "Removed",
};

const COMPARISON_STATUS_LABELS: Record<string, string> = {
  ...CONDITION_LABELS,
  ...TRANSMISSION_LABELS,
  ...DRIVETRAIN_LABELS,
  ...FUEL_TYPE_LABELS,
  ...BODY_STYLE_LABELS,
  ...STORED_LISTING_STATUS_LABELS,
  Interested: "Interested",
  "Contacted seller": "Contacted seller",
  "Scheduled test drive": "Scheduled test drive",
  "Test driven": "Test driven",
  "Under consideration": "Under consideration",
  Purchased: "Purchased",
  Rejected: "Rejected",
};

export function formatStoredListingStatus(status: string | null): string {
  if (status === null) return NOT_SPECIFIED;
  return STORED_LISTING_STATUS_LABELS[status] ?? formatChangeType(status);
}

export function formatComparisonValue(
  format: ComparisonFormat,
  value: string | number | null,
): string {
  if (value === null) return NOT_SPECIFIED;
  switch (format) {
    case "price":
      return formatPrice(typeof value === "number" ? value : null);
    case "mileage":
      return formatMileage(typeof value === "number" ? value : null);
    case "year":
      return typeof value === "number" ? String(value) : NOT_SPECIFIED;
    case "status":
      return COMPARISON_STATUS_LABELS[String(value)] ?? formatChangeType(String(value));
    case "text":
      return typeof value === "string" ? displayText(value) : String(value);
  }
}

export const TRACKING_STATUS_LABELS: Record<TrackingStatus, TrackingStatus> = {
  Interested: "Interested",
  "Contacted seller": "Contacted seller",
  "Scheduled test drive": "Scheduled test drive",
  "Test driven": "Test driven",
  "Under consideration": "Under consideration",
  Purchased: "Purchased",
  Rejected: "Rejected",
};

export interface VehicleTitleFields {
  year: number | null;
  make: string | null;
  model: string | null;
  trim: string | null;
}

export function formatVehicleTitle(vehicle: VehicleTitleFields): string {
  const parts = [
    vehicle.year === null ? null : String(vehicle.year),
    vehicle.make,
    vehicle.model,
    vehicle.trim,
  ].filter((part): part is string => part !== null && part.trim() !== "");
  return parts.length > 0 ? parts.join(" ") : "Vehicle details not specified";
}

export function formatProviderName(providerId: string): string {
  const words = providerId.split(/[-_]+/).filter((word) => word.length > 0);
  if (words.length === 0) return providerId;
  return words.map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`).join(" ");
}

export function formatSourceBadge(listing: Pick<SearchListingResponse, "providerId">): string {
  return formatProviderName(listing.providerId);
}

export function formatCondition(condition: Condition | null): string {
  return condition === null ? NOT_SPECIFIED : CONDITION_LABELS[condition];
}

export function formatTransmission(transmission: Transmission | null): string {
  return transmission === null ? NOT_SPECIFIED : TRANSMISSION_LABELS[transmission];
}

export function formatDrivetrain(drivetrain: Drivetrain | null): string {
  return drivetrain === null ? NOT_SPECIFIED : DRIVETRAIN_LABELS[drivetrain];
}

export function formatFuelType(fuelType: FuelType | null): string {
  return fuelType === null ? NOT_SPECIFIED : FUEL_TYPE_LABELS[fuelType];
}

export function formatBodyStyle(bodyStyle: BodyStyle | null): string {
  return bodyStyle === null ? NOT_SPECIFIED : BODY_STYLE_LABELS[bodyStyle];
}
