ALTER TABLE `posts` ADD `kind` text DEFAULT 'post' NOT NULL;
--> statement-breakpoint
UPDATE `posts` SET `kind` = 'article' WHERE `title` IS NOT NULL AND trim(`title`) <> '';
