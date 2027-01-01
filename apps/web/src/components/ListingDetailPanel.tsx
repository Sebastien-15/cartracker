import type { NormalizedListing } from "@cartracker/domain";
import {
  displayText,
  formatBodyStyle,
  formatCondition,
  formatDate,
  formatDrivetrain,
  formatFuelType,
  formatLocation,
  formatMileage,
  formatPrice,
  formatProviderName,
  formatTransmission,
  formatVehicleTitle,
} from "../search/format.ts";

export interface ListingDetailPanelProps {
  listing: NormalizedListing;
  saved: boolean;
  saving: boolean;
  removing: boolean;
  actionError: string | null;
  recentViewWarning: string | null;
  onClose: () => void;
  onSave: () => void;
  onRemove: () => void;
}

export function ListingDetailPanel({
  listing,
  saved,
  saving,
  removing,
  actionError,
  recentViewWarning,
  onClose,
  onSave,
  onRemove,
}: ListingDetailPanelProps) {
  const title = formatVehicleTitle(listing);
  const imageUrl = listing.imageUrls[0];

  return (
    <section className="detail-panel" role="dialog" aria-label="Listing details">
      <div className="detail-header">
        <div>
          <p className="detail-source">
            {formatProviderName(listing.providerId)} ({listing.providerId})
          </p>
          <h2>{title}</h2>
        </div>
        <button type="button" className="secondary-button" onClick={onClose}>
          Close details
        </button>
      </div>

      {recentViewWarning && (
        <p className="inline-warning" role="status">
          {recentViewWarning}
        </p>
      )}
      {actionError && (
        <p className="inline-error" role="alert">
          {actionError}
        </p>
      )}

      {imageUrl && (
        <div className="detail-image">
          <img src={imageUrl} alt={title} />
        </div>
      )}

      <p className="listing-price">
        <span>{formatPrice(listing.price)}</span>
        {listing.previousPrice !== null && listing.previousPrice !== listing.price && (
          <span className="previous-price">Previous {formatPrice(listing.previousPrice)}</span>
        )}
      </p>

      <dl className="detail-specs">
        <div>
          <dt>Mileage</dt>
          <dd>{formatMileage(listing.mileage)}</dd>
        </div>
        <div>
          <dt>Year</dt>
          <dd>{listing.year ?? "Not specified"}</dd>
        </div>
        <div>
          <dt>Make</dt>
          <dd>{displayText(listing.make)}</dd>
        </div>
        <div>
          <dt>Model</dt>
          <dd>{displayText(listing.model)}</dd>
        </div>
        <div>
          <dt>Trim</dt>
          <dd>{displayText(listing.trim)}</dd>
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
          <dt>Location</dt>
          <dd>{formatLocation(listing.location)}</dd>
        </div>
        <div>
          <dt>Listing status</dt>
          <dd>{displayText(listing.listingStatus)}</dd>
        </div>
        <div>
          <dt>Listed</dt>
          <dd>{formatDate(listing.dateFirstObserved)}</dd>
        </div>
        <div>
          <dt>Last updated</dt>
          <dd>{formatDate(listing.dateLastUpdated)}</dd>
        </div>
      </dl>

      <div className="detail-actions">
        {saved ? (
          <button type="button" className="secondary-button" disabled={removing} onClick={onRemove}>
            {removing ? "Removing…" : "Remove from tracking"}
          </button>
        ) : (
          <button type="button" className="primary-button" disabled={saving} onClick={onSave}>
            {saving ? "Saving…" : "Save to tracking"}
          </button>
        )}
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
    </section>
  );
}
