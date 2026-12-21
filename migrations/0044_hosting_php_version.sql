-- Per-site runtime choice: PHP version (8.1-8.5, picked at publish,
-- switchable in site settings) and database version. The database is
-- MariaDB 11.8 (MySQL-compatible); existing sites ran PHP 8.4.
ALTER TABLE `hosted_site` ADD `php_version` text DEFAULT '8.4' NOT NULL;
--> statement-breakpoint
ALTER TABLE `hosted_site` ADD `mysql_version` text DEFAULT 'mariadb-11.8' NOT NULL;
