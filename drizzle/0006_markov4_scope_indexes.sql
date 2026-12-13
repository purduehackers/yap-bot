ALTER TABLE `markov4` ADD `guildId` integer REFERENCES guilds(guildId);--> statement-breakpoint
ALTER TABLE `markov4` ADD `channelId` integer;--> statement-breakpoint
ALTER TABLE `markov4` ADD `userId` integer REFERENCES users(userId);--> statement-breakpoint
CREATE INDEX `markov4_guild_prefix_idx` ON `markov4` (`guildId`,`prefixId`,`userId`);--> statement-breakpoint
CREATE INDEX `markov4_channel_prefix_idx` ON `markov4` (`channelId`,`prefixId`,`userId`);