CREATE TABLE `listing_change_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`listing_id` integer NOT NULL,
	`change_type` text NOT NULL,
	`old_value` text,
	`new_value` text,
	`detected_at` text NOT NULL,
	`idempotency_key` text NOT NULL,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE cascade ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `listing_change_events_idempotency_key_unique` ON `listing_change_events` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `listing_change_events_listing_detected_idx` ON `listing_change_events` (`listing_id`,`detected_at`);--> statement-breakpoint
CREATE TABLE `listing_price_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`listing_id` integer NOT NULL,
	`price_cents` integer NOT NULL,
	`observed_at` text NOT NULL,
	`idempotency_key` text,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE cascade ON DELETE cascade,
	CONSTRAINT "listing_price_history_price_nonnegative" CHECK("listing_price_history"."price_cents" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `listing_price_history_idempotency_key_unique` ON `listing_price_history` (`idempotency_key`);--> statement-breakpoint
CREATE INDEX `listing_price_history_listing_observed_idx` ON `listing_price_history` (`listing_id`,`observed_at`);--> statement-breakpoint
CREATE TABLE `listings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`provider_id` text NOT NULL,
	`provider_listing_id` text NOT NULL,
	`vehicle_id` integer NOT NULL,
	`current_price_cents` integer,
	`previous_price_cents` integer,
	`mileage` integer,
	`condition` text,
	`seller` text,
	`city` text,
	`state` text,
	`postal_code` text,
	`latitude` real,
	`longitude` real,
	`listing_url` text,
	`images` text,
	`attributes` text,
	`status` text,
	`first_observed_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`last_updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`last_checked_at` text,
	FOREIGN KEY (`provider_id`) REFERENCES `providers`(`id`) ON UPDATE cascade ON DELETE restrict,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE cascade ON DELETE restrict,
	CONSTRAINT "listings_price_nonnegative" CHECK(("listings"."current_price_cents" IS NULL OR "listings"."current_price_cents" >= 0) AND ("listings"."previous_price_cents" IS NULL OR "listings"."previous_price_cents" >= 0)),
	CONSTRAINT "listings_mileage_nonnegative" CHECK("listings"."mileage" IS NULL OR "listings"."mileage" >= 0),
	CONSTRAINT "listings_coordinates_valid" CHECK(("listings"."latitude" IS NULL OR ("listings"."latitude" >= -90 AND "listings"."latitude" <= 90)) AND ("listings"."longitude" IS NULL OR ("listings"."longitude" >= -180 AND "listings"."longitude" <= 180))),
	CONSTRAINT "listings_status_valid" CHECK("listings"."status" IS NULL OR "listings"."status" IN ('active', 'unavailable', 'sold', 'removed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `listings_provider_listing_unique` ON `listings` (`provider_id`,`provider_listing_id`);--> statement-breakpoint
CREATE INDEX `listings_vehicle_id_idx` ON `listings` (`vehicle_id`);--> statement-breakpoint
CREATE INDEX `listings_provider_status_idx` ON `listings` (`provider_id`,`status`);--> statement-breakpoint
CREATE INDEX `listings_status_idx` ON `listings` (`status`);--> statement-breakpoint
CREATE INDEX `listings_price_idx` ON `listings` (`current_price_cents`);--> statement-breakpoint
CREATE INDEX `listings_mileage_idx` ON `listings` (`mileage`);--> statement-breakpoint
CREATE INDEX `listings_condition_idx` ON `listings` (`condition`);--> statement-breakpoint
CREATE INDEX `listings_state_city_idx` ON `listings` (`state`,`city`);--> statement-breakpoint
CREATE INDEX `listings_coordinates_idx` ON `listings` (`latitude`,`longitude`);--> statement-breakpoint
CREATE INDEX `listings_status_last_checked_idx` ON `listings` (`status`,`last_checked_at`);--> statement-breakpoint
CREATE INDEX `listings_last_checked_idx` ON `listings` (`last_checked_at`);--> statement-breakpoint
CREATE INDEX `listings_first_observed_idx` ON `listings` (`first_observed_at`);--> statement-breakpoint
CREATE INDEX `listings_last_updated_idx` ON `listings` (`last_updated_at`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`type` text NOT NULL,
	`channel` text DEFAULT 'in_app' NOT NULL,
	`payload` text,
	`listing_id` integer,
	`change_event_id` integer,
	`saved_search_id` integer,
	`read_at` text,
	`delivery_state` text DEFAULT 'pending' NOT NULL,
	`delivered_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE cascade ON DELETE set null,
	FOREIGN KEY (`change_event_id`) REFERENCES `listing_change_events`(`id`) ON UPDATE cascade ON DELETE set null,
	FOREIGN KEY (`saved_search_id`) REFERENCES `saved_searches`(`id`) ON UPDATE cascade ON DELETE set null,
	CONSTRAINT "notifications_channel_valid" CHECK("notifications"."channel" IN ('in_app', 'email', 'push')),
	CONSTRAINT "notifications_delivery_state_valid" CHECK("notifications"."delivery_state" IN ('pending', 'delivered', 'failed', 'skipped'))
);
--> statement-breakpoint
CREATE INDEX `notifications_read_created_idx` ON `notifications` (`read_at`,`created_at`);--> statement-breakpoint
CREATE INDEX `notifications_created_at_idx` ON `notifications` (`created_at`);--> statement-breakpoint
CREATE INDEX `notifications_delivery_state_idx` ON `notifications` (`delivery_state`);--> statement-breakpoint
CREATE INDEX `notifications_listing_id_idx` ON `notifications` (`listing_id`);--> statement-breakpoint
CREATE INDEX `notifications_change_event_id_idx` ON `notifications` (`change_event_id`);--> statement-breakpoint
CREATE INDEX `notifications_saved_search_id_idx` ON `notifications` (`saved_search_id`);--> statement-breakpoint
CREATE TABLE `providers` (
	`id` text PRIMARY KEY NOT NULL,
	`display_name` text NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`status` text,
	`metadata` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT "providers_id_format" CHECK(length("providers"."id") BETWEEN 1 AND 64 AND "providers"."id" GLOB '[a-z0-9]*' AND "providers"."id" NOT GLOB '*[^a-z0-9-]*')
);
--> statement-breakpoint
CREATE TABLE `saved_searches` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`criteria` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`preferences` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	CONSTRAINT "settings_single_row" CHECK("settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `tracked_vehicles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`vehicle_id` integer NOT NULL,
	`listing_id` integer,
	`notes` text,
	`status` text DEFAULT 'Interested' NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`vehicle_id`) REFERENCES `vehicles`(`id`) ON UPDATE cascade ON DELETE cascade,
	FOREIGN KEY (`listing_id`) REFERENCES `listings`(`id`) ON UPDATE cascade ON DELETE set null,
	CONSTRAINT "tracked_vehicles_status_valid" CHECK("tracked_vehicles"."status" IN ('Interested', 'Contacted seller', 'Scheduled test drive', 'Test driven', 'Under consideration', 'Purchased', 'Rejected'))
);
--> statement-breakpoint
CREATE INDEX `tracked_vehicles_vehicle_id_idx` ON `tracked_vehicles` (`vehicle_id`);--> statement-breakpoint
CREATE INDEX `tracked_vehicles_listing_id_idx` ON `tracked_vehicles` (`listing_id`);--> statement-breakpoint
CREATE INDEX `tracked_vehicles_status_idx` ON `tracked_vehicles` (`status`);--> statement-breakpoint
CREATE INDEX `tracked_vehicles_created_at_idx` ON `tracked_vehicles` (`created_at`);--> statement-breakpoint
CREATE TABLE `vehicles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`year` integer,
	`make` text,
	`model` text,
	`trim` text,
	`body_style` text,
	`transmission` text,
	`drivetrain` text,
	`fuel_type` text,
	`engine` text,
	`exterior_color` text,
	`interior_color` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `vehicles_make_model_year_idx` ON `vehicles` (`make`,`model`,`year`);--> statement-breakpoint
CREATE INDEX `vehicles_year_idx` ON `vehicles` (`year`);--> statement-breakpoint
CREATE INDEX `vehicles_model_idx` ON `vehicles` (`model`);--> statement-breakpoint
CREATE INDEX `vehicles_body_style_idx` ON `vehicles` (`body_style`);--> statement-breakpoint
CREATE INDEX `vehicles_transmission_idx` ON `vehicles` (`transmission`);--> statement-breakpoint
CREATE INDEX `vehicles_drivetrain_idx` ON `vehicles` (`drivetrain`);--> statement-breakpoint
CREATE INDEX `vehicles_fuel_type_idx` ON `vehicles` (`fuel_type`);--> statement-breakpoint
CREATE INDEX `vehicles_exterior_color_idx` ON `vehicles` (`exterior_color`);--> statement-breakpoint
CREATE INDEX `vehicles_interior_color_idx` ON `vehicles` (`interior_color`);