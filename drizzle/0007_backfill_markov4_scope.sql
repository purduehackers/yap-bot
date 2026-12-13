UPDATE markov4
SET (guildId, channelId, userId) = (m.guildId, m.channelId, m.userId)
FROM messages AS m
WHERE m.messageId = markov4.messageId;
