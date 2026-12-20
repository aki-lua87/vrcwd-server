CREATE TABLE `user_world_tags` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`world_id` text NOT NULL,
	`tag_name` text NOT NULL,
	`created_at` integer DEFAULT (cast (unixepoch () as int)),
	`updated_at` integer DEFAULT (cast (unixepoch () as int))
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`secret_user_id` text NOT NULL,
	`user_name` text,
	`created_at` integer DEFAULT (cast (unixepoch () as int)),
	`updated_at` integer DEFAULT (cast (unixepoch () as int))
);
--> statement-breakpoint
CREATE TABLE `worlds_master` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`world_id` text NOT NULL,
	`world_name` text NOT NULL,
	`world_description` text,
	`world_thumbnail_image_url` text,
	`world_author_name` text NOT NULL,
	`created_at` integer DEFAULT (cast (unixepoch () as int)),
	`updated_at` integer DEFAULT (cast (unixepoch () as int))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `unique_user_world_tags` ON `user_world_tags` (`user_id`,`world_id`,`tag_name`);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_users_user_id` ON `users` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_users_secret_user_id` ON `users` (`secret_user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `unique_worlds_master_world_id` ON `worlds_master` (`world_id`);