CREATE TABLE `user_folder_favorites` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`folder_id` integer NOT NULL,
	`created_at` integer DEFAULT (cast (unixepoch () as int)),
	`updated_at` integer DEFAULT (cast (unixepoch () as int))
);
--> statement-breakpoint
DROP INDEX IF EXISTS `unique_users_secret_user_id`;--> statement-breakpoint
CREATE UNIQUE INDEX `unique_user_folder_favorites` ON `user_folder_favorites` (`user_id`,`folder_id`);--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `uuid_user_id`;