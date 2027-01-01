import type {
  ComparisonFormat,
  ComparisonRow,
  TrackedListing,
  TrackedVehicle,
} from "@cartracker/domain";

function formatLocation(location: TrackedListing | null): string | null {
  if (location === null) return null;
  const cityState = [location.city, location.state]
    .filter((part): part is string => part !== null && part.trim() !== "")
    .join(", ");
  if (cityState && location.postalCode) return `${cityState} ${location.postalCode}`;
  if (cityState) return cityState;
  if (location.postalCode) return `ZIP ${location.postalCode}`;
  return null;
}

type ComparisonValue = string | number | null;

interface ComparisonField {
  key: string;
  label: string;
  format: ComparisonFormat;
  value: (item: TrackedVehicle) => ComparisonValue;
}

const COMPARISON_FIELDS: readonly ComparisonField[] = [
  {
    key: "price",
    label: "Price",
    format: "price",
    value: (item) => item.listing?.currentPriceCents ?? null,
  },
  {
    key: "previousPrice",
    label: "Previous price",
    format: "price",
    value: (item) => item.listing?.previousPriceCents ?? null,
  },
  {
    key: "mileage",
    label: "Mileage",
    format: "mileage",
    value: (item) => item.listing?.mileage ?? null,
  },
  {
    key: "year",
    label: "Year",
    format: "year",
    value: (item) => item.vehicle.year,
  },
  {
    key: "condition",
    label: "Condition",
    format: "status",
    value: (item) => item.listing?.condition ?? null,
  },
  {
    key: "trim",
    label: "Trim",
    format: "text",
    value: (item) => item.vehicle.trim,
  },
  {
    key: "bodyStyle",
    label: "Body style",
    format: "status",
    value: (item) => item.vehicle.bodyStyle,
  },
  {
    key: "transmission",
    label: "Transmission",
    format: "status",
    value: (item) => item.vehicle.transmission,
  },
  {
    key: "drivetrain",
    label: "Drivetrain",
    format: "status",
    value: (item) => item.vehicle.drivetrain,
  },
  {
    key: "fuelType",
    label: "Fuel type",
    format: "status",
    value: (item) => item.vehicle.fuelType,
  },
  {
    key: "exteriorColor",
    label: "Exterior color",
    format: "text",
    value: (item) => item.vehicle.exteriorColor,
  },
  {
    key: "interiorColor",
    label: "Interior color",
    format: "text",
    value: (item) => item.vehicle.interiorColor,
  },
  {
    key: "engine",
    label: "Engine",
    format: "text",
    value: (item) => item.vehicle.engine,
  },
  {
    key: "seller",
    label: "Seller",
    format: "text",
    value: (item) => item.listing?.seller ?? null,
  },
  {
    key: "location",
    label: "Location",
    format: "text",
    value: (item) => formatLocation(item.listing),
  },
  {
    key: "listingStatus",
    label: "Listing status",
    format: "status",
    value: (item) => item.listing?.status ?? null,
  },
  {
    key: "trackingStatus",
    label: "Tracking status",
    format: "status",
    value: (item) => item.status,
  },
  {
    key: "source",
    label: "Source",
    format: "text",
    value: (item) => item.listing?.providerId ?? null,
  },
];

/** Build side-by-side comparison rows aligned with the requested tracked items. */
export function buildComparisonRows(items: readonly TrackedVehicle[]): ComparisonRow[] {
  return COMPARISON_FIELDS.map((field) => ({
    key: field.key,
    label: field.label,
    format: field.format,
    values: items.map((item) => field.value(item)),
  }));
}
