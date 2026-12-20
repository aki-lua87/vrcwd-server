CREATE TABLE `user_folder_orders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`folder_id` integer NOT NULL,
	`display_order` integer NOT NULL,
	`created_at` integer DEFAULT (cast (unixepoch () as int)),
	`updated_at` integer DEFAULT (cast (unixepoch () as int))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `unique_user_folder_orders` ON `user_folder_orders` (`user_id`,`folder_id`);