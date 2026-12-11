CREATE TABLE `admin_actions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`action` text NOT NULL,
	`user_id` integer NOT NULL,
	`admin_email` text,
	`before_expires_at` text,
	`after_expires_at` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `admin_actions_user_id_idx` ON `admin_actions` (`user_id`);--> statement-breakpoint
CREATE TABLE `ops_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`code` text NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ops_events_kind_created_at_idx` ON `ops_events` (`kind`,`created_at`);--> statement-breakpoint
ALTER TABLE `crawl_logs` ADD `error` text;--> statement-breakpoint
CREATE INDEX `crawl_logs_board_started_at_idx` ON `crawl_logs` (`board_type`,`started_at`);