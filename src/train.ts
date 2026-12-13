import { traceQuery } from "@/db/trace";
import { type Message } from "discord.js";
import { Tokenizr } from "tokenizr";
import {
    markov4PrefixTable,
    markov4Table,
    messagesTable,
    usersTable,
} from "./db/schema";
import { db } from "./db";
import { eq } from "drizzle-orm";

enum Tokens {
    Space = "space",
    Punctuation = "punctuation",
    Word = "word",
    Eof = "EOF",
}

export function* tokenize(message: string) {
    const lexer = new Tokenizr();
    lexer.rule(/\p{Separator}+/u, (ctx) => {
        ctx.accept(Tokens.Space);
    });
    lexer.rule(/[\p{Punctuation}\p{Symbol}]/u, (ctx) => {
        ctx.accept(Tokens.Punctuation);
    });
    lexer.rule(/[^\p{Punctuation}\p{Symbol}\p{Separator}]+/u, (ctx) => {
        ctx.accept(Tokens.Word);
    });
    lexer.input(message);
    while (true) {
        const token = lexer.token()!;
        if (token.type === Tokens.Eof) {
            return token.text;
        } else {
            yield token.text;
        }
    }
}

async function getOrCreatePrefixId(
    word1: string | null,
    word2: string | null,
    word3: string | null,
    word4: string | null,
    transaction?: Parameters<Parameters<typeof db.transaction>[0]>[0],
): Promise<number> {
    const result = await traceQuery(
        (transaction ?? db)
            .insert(markov4PrefixTable)
            .values({ word1, word2, word3, word4 })
            .onConflictDoUpdate({
                target: [
                    markov4PrefixTable.word1,
                    markov4PrefixTable.word2,
                    markov4PrefixTable.word3,
                    markov4PrefixTable.word4,
                ],
                set: { prefixId: markov4PrefixTable.prefixId },
            })
            .returning({ prefixId: markov4PrefixTable.prefixId }),
    );
    if (result.length !== 1)
        throw new Error("Expected one matching prefix row");
    return result[0]!.prefixId;
}

async function insertMarkovRow(
    source: Pick<
        typeof messagesTable.$inferSelect,
        "messageId" | "guildId" | "channelId" | "userId"
    >,
    word5: string | null,
    prefixId: number,
    nextPrefixId: number | null,
    transaction?: Parameters<Parameters<typeof db.transaction>[0]>[0],
) {
    await traceQuery(
        (transaction ?? db).insert(markov4Table).values({
            messageId: source.messageId,
            guildId: source.guildId,
            channelId: source.channelId,
            userId: source.userId,
            word5,
            prefixId,
            nextPrefixId,
        }),
    );
}

export async function addMessageToMarkov4(
    message: Message,
    transaction?: Parameters<Parameters<typeof db.transaction>[0]>[0],
) {
    if (message.author.bot || message.content.trim().length === 0) {
        return;
    }
    const [storedMessage] = await traceQuery(
        (transaction ?? db)
            .select({
                messageId: messagesTable.messageId,
                guildId: messagesTable.guildId,
                channelId: messagesTable.channelId,
                userId: messagesTable.userId,
                optedOut: usersTable.optedOut,
            })
            .from(messagesTable)
            .leftJoin(usersTable, eq(usersTable.userId, messagesTable.userId))
            .where(eq(messagesTable.messageId, message.id)),
    );
    if (!storedMessage || storedMessage.optedOut) return;

    const prefix: (string | null)[] = [null, null, null, null];
    for (const token of tokenize(message.content)) {
        const prefixId = await getOrCreatePrefixId(
            prefix[0]!,
            prefix[1]!,
            prefix[2]!,
            prefix[3]!,
        );
        const nextPrefixId = await getOrCreatePrefixId(
            prefix[1]!,
            prefix[2]!,
            prefix[3]!,
            token,
        );
        await insertMarkovRow(storedMessage, token, prefixId, nextPrefixId);
        prefix.shift();
        prefix.push(token);
    }
    const prefixId = await getOrCreatePrefixId(
        prefix[0]!,
        prefix[1]!,
        prefix[2]!,
        prefix[3]!,
    );
    await insertMarkovRow(storedMessage, null, prefixId, null);
}
