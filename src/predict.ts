import * as Sentry from "@sentry/bun";
import { traceQuery } from "@/db/trace";
import { and, eq, min, sql } from "drizzle-orm";
import { db } from "./db";
import { markov4PrefixTable, markov4Table } from "./db/schema";
import { tokenize } from "./train";

export class CannotExtrapolate extends Error {
    public prompt: string;

    constructor(prompt: string) {
        super(`cannot extrapolate from prompt "${prompt}"`);
        this.prompt = prompt;
    }
}

export interface CitedMessage {
    token: string;
    guildId: string;
    channelId: string;
    messageId: string;
}
export interface GeneratedSentence {
    sentence: string;
    citedMessages: CitedMessage[];
}
export async function generateSentence(
    prompt: string,
    guildId: string,
    authorId?: string,
    channelId?: string,
): Promise<GeneratedSentence> {
    return Sentry.startSpan(
        { name: "generateSentence", op: "function" },
        async () => {
            const tokens = Array.from(tokenize(prompt));
            const citedMessages: CitedMessage[] = [];
            let isFirstToken = true;
            await db.transaction(async (tx) => {
                const prefixResult = await traceQuery(
                    tx
                        .select({ prefixId: markov4PrefixTable.prefixId })
                        .from(markov4PrefixTable)
                        .where(
                            and(
                                sql`${markov4PrefixTable.word1} IS ${tokens.at(-4) ?? null}`,
                                sql`${markov4PrefixTable.word2} IS ${tokens.at(-3) ?? null}`,
                                sql`${markov4PrefixTable.word3} IS ${tokens.at(-2) ?? null}`,
                                sql`${markov4PrefixTable.word4} IS ${tokens.at(-1) ?? null}`,
                            ),
                        ),
                );
                console.log({ prefixResult });
                let prefixId: number | null = prefixResult[0]?.prefixId ?? null;
                while (prefixId !== null) {
                    const picked = tx
                        .select({
                            key: min(sql`RANDOM()`).as("random_key"),
                            selectedRowId: sql<number>`rowid`.as(
                                "selected_rowid",
                            ),
                        })
                        .from(markov4Table)
                        .where(
                            and(
                                eq(markov4Table.prefixId, prefixId),
                                channelId
                                    ? eq(markov4Table.channelId, channelId)
                                    : eq(markov4Table.guildId, guildId),
                                authorId
                                    ? eq(markov4Table.userId, authorId)
                                    : undefined,
                            ),
                        )
                        .as("picked");
                    const tokenResult = await traceQuery(
                        tx
                            .select({
                                key: picked.key,
                                word5: markov4Table.word5,
                                messageId: markov4Table.messageId,
                                channelId: markov4Table.channelId,
                                guildId: markov4Table.guildId,
                                nextPrefixId: markov4Table.nextPrefixId,
                            })
                            .from(picked)
                            .innerJoin(
                                markov4Table,
                                sql`${markov4Table}.rowid = ${picked.selectedRowId}`,
                            ),
                    );
                    console.log({ tokenResult });
                    const token = tokenResult[0]?.word5 ?? null;
                    if (token === null) break;
                    isFirstToken = false;
                    tokens.push(token);
                    const citation: CitedMessage | undefined =
                        tokenResult[0]?.guildId != null &&
                        tokenResult[0]?.channelId != null
                            ? {
                                  token,
                                  messageId: tokenResult[0].messageId,
                                  guildId: tokenResult[0].guildId,
                                  channelId: tokenResult[0].channelId,
                              }
                            : undefined;
                    if (citation && token.trim() !== "") {
                        const lastCitation = citedMessages.at(-1);
                        if (
                            lastCitation &&
                            lastCitation.messageId == citation.messageId
                        ) {
                            lastCitation.token += " " + citation.token;
                        } else {
                            citedMessages.push(citation);
                        }
                    }
                    if (tokens.length > 1000) {
                        throw new Error("runaway message");
                    }
                    prefixId = tokenResult[0]?.nextPrefixId ?? null;
                }
            });
            if (isFirstToken) {
                throw new CannotExtrapolate(prompt);
            }
            return {
                sentence: tokens.join(""),
                citedMessages,
            };
        },
    );
}
