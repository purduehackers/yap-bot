import {
    sqliteTable,
    text,
    index,
    integer,
    unique,
    uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { discordId } from "./discord-id";

export const guildsTable = sqliteTable("guilds", {
    guildId: discordId().primaryKey(),
});

export const usersTable = sqliteTable("users", {
    userId: discordId().primaryKey(),
    username: text().notNull(),
    optedOut: integer({ mode: "boolean" }).default(false).notNull(),
    isBot: integer({ mode: "boolean" }).default(false).notNull(),
});

export const messagesTable = sqliteTable(
    "messages",
    {
        messageId: discordId().primaryKey(),
        userId: discordId().references(() => usersTable.userId),
        guildId: discordId().references(() => guildsTable.guildId),
        channelId: discordId().notNull(),
        timestamp: text().notNull(),
        content: text().notNull(),
    },
    (table) => [
        index("messages_guildId").on(table.guildId),
        index("messages_guildId_userId_idx").on(table.guildId, table.userId),
        index("messages_channelId_idx").on(table.channelId),
    ],
);

export const markov4PrefixTable = sqliteTable(
    "markov4_prefix",
    {
        prefixId: integer().primaryKey(),
        word1: text(),
        word2: text(),
        word3: text(),
        word4: text(),
    },
    (table) => [
        uniqueIndex("idx_markov4_prefix_prefix").on(
            table.word1,
            table.word2,
            table.word3,
            table.word4,
        ),
    ],
);

export const markov4Table = sqliteTable(
    "markov4",
    {
        messageId: discordId()
            .notNull()
            .references(() => messagesTable.messageId),
        guildId: discordId().references(() => guildsTable.guildId),
        channelId: discordId(),
        userId: discordId().references(() => usersTable.userId),
        prefixId: integer()
            .notNull()
            .references(() => markov4PrefixTable.prefixId),
        nextPrefixId: integer().references(() => markov4PrefixTable.prefixId),
        word5: text(),
    },
    (table) => [
        /* matches the pattern
           /imitate user
        */
        index("markov4_guild_prefix_idx").on(
            table.guildId,
            table.prefixId,
            table.userId,
        ),
        /* matches the pattern
           /imitate user channel
        */
        index("markov4_channel_prefix_idx").on(
            table.channelId,
            table.prefixId,
            table.userId,
        ),
        index("markov4_prefix_idx_covering_messageId").on(
            table.prefixId,
            table.messageId,
        ),
    ],
);
