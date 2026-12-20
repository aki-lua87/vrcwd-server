CREATE TABLE `user_folder_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`folder_id` text NOT NULL,
	`world_id` text NOT NULL,
	`comment` text,
	`addition_at` integer DEFAULT (cast (unixepoch () as int)),
	`created_at` integer DEFAULT (cast (unixepoch () as int)),
	`updated_at` integer DEFAULT (cast (unixepoch () as int))
);
--> statement-breakpoint
CREATE TABLE `user_folders` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`folder_name` text NOT NULL,
	`is_private` integer DEFAULT 1,
	`comment` text,
	`created_at` integer DEFAULT (cast (unixepoch () as int)),
	`updated_at` integer DEFAULT (cast (unixepoch () as int))
);
--> statement-breakpoint
ALTER TABLE `users` RENAME COLUMN `secret_user_id` TO `uuid_user_id`;--> statement-breakpoint
DROP INDEX IF EXISTS `unique_users_secret_user_id`;--> statement-breakpoint
CREATE UNIQUE INDEX `unique_user_folder_items` ON `user_folder_items` (`user_id`,`folder_id`,`world_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_user_folder` ON `user_folders` (`user_id`,`folder_name`);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_users_secret_user_id` ON `users` (`uuid_user_id`);