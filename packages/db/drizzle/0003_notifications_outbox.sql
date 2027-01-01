ALTER TABLE `notifications` ADD `idempotency_key` text;--> statement-breakpoint
ALTER TABLE `notifications` ADD `delivery_attempts` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `notifications` ADD `last_delivery_error` text;--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_idempotency_key_unique` ON `notifications` (`idempotency_key`);