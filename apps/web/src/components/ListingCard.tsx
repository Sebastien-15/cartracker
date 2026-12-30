import type { SearchListingResponse } from "@cartracker/domain";
import {
  displayText,
  formatBodyStyle,
  formatCondition,
  formatDate,
  formatDistance,
  formatDrivetrain,
  formatFuelType,
  formatLocation,
  formatMileage,
  formatPrice,
  formatSourceBadge,
  formatTransmission,
  formatVehicleTitle,
} from "../search/format.ts";
import type { ViewMode } from "./ResultsToolbar.tsx";

export interface ListingCardProps {
  listing: SearchListingResponse;
  layout: ViewMode;
}

export function ListingCard({ listing, layout }: ListingCardProps) {
  const title = formatVehicleTitle(listing);
  const sourceName = formatSourceBadge(listing);
  const imageUrl = listing.imageUrls[0];

  return (
    <article
      className={`listing-card listing-card--${layout}`}
      aria-label={title}
      data-testid={`listing-${listing.providerId}-${listing.providerListingId}`}
    >
      {imageUrl && (
        <div className="listing-image">
          <img src={imageUrl} alt={title} loading="lazy" />
        </div>
      )}
      <div className="listing-body">
        <div className="listing-header">
          <span
            className="source-badge"
            data-testid="source-badge"
            title={`Provider: ${listing.providerId}`}
          >
            {sourceName}
          </span>
          <span className="condition-badge">{formatCondition(listing.condition)}</span>
        </div>

        <h3>{title}</h3>

        <p className="listing-price">
          <span>{formatPrice(listing.price)}</span>
          {listing.previousPrice !== null && listing.previousPrice !== listing.price && (
            <span className="previous-price">Previous {formatPrice(listing.previousPrice)}</span>
          )}
        </p>

        <dl className="listing-specs">
          <div>
            <dt>Mileage</dt>
            <dd>{formatMileage(listing.mileage)}</dd>
          </div>
          <div>
            <dt>Location</dt>
            <dd>{formatLocation(listing.location)}</dd>
          </div>
          <div>
            <dt>Distance</dt>
            <dd>{formatDistance(listing.distanceMiles)}</dd>
          </div>
          <div>
            <dt>Condition</dt>
            <dd>{formatCondition(listing.condition)}</dd>
          </div>
          <div>
            <dt>Transmission</dt>
            <dd>{formatTransmission(listing.transmission)}</dd>
          </div>
          <div>
            <dt>Drivetrain</dt>
            <dd>{formatDrivetrain(listing.drivetrain)}</dd>
          </div>
          <div>
            <dt>Fuel type</dt>
            <dd>{formatFuelType(listing.fuelType)}</dd>
          </div>
          <div>
            <dt>Body style</dt>
            <dd>{formatBodyStyle(listing.bodyStyle)}</dd>
          </div>
          <div>
            <dt>Exterior color</dt>
            <dd>{displayText(listing.exteriorColor)}</dd>
          </div>
          <div>
            <dt>Interior color</dt>
            <dd>{displayText(listing.interiorColor)}</dd>
          </div>
          <div>
            <dt>Engine</dt>
            <dd>{displayText(listing.engine)}</dd>
          </div>
          <div>
            <dt>Seller</dt>
            <dd>{displayText(listing.sellerName)}</dd>
          </div>
          <div>
            <dt>Listed</dt>
            <dd>{formatDate(listing.dateFirstObserved)}</dd>
          </div>
        </dl>

        <a
          className="listing-link"
          href={listing.listingUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          View original listing
          <span className="visually-hidden"> (opens in a new tab)</span>
        </a>
      </div>
    </article>
  );
}
