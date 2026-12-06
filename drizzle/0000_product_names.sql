CREATE TABLE `product_name_overrides` (
	`product_id` text PRIMARY KEY NOT NULL,
	`display_name` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`updated_at` text NOT NULL
);
