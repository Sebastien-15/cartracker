CREATE TABLE `recently_viewed_listings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`listing_id` integer NOT NULL,
	`viewed_at` text NOT NULL,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `recently_viewed_listings_listing_id_unique` ON `recently_viewed_listings` (`listing_id`);--> statement-breakpoint
CREATE INDEX `recently_viewed_listings_viewed_at_idx` ON `recently_viewed_listings` (`viewed_at`);