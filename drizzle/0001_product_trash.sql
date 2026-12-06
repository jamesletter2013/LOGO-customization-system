CREATE TABLE `product_trash` (
	`product_id` text PRIMARY KEY NOT NULL,
	`state` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`deleted_at` text,
	`expires_at` text
);
--> statement-breakpoint
CREATE INDEX `product_trash_expiry_idx` ON `product_trash` (`state`,`expires_at`);