import { pool } from "./pool.js";

// The staff's announcements to every guild (hyzen_web_guild_announcements, written by the site's admin → Guildas →
// Anúncios, with one row per guild in hyzen_web_guild_announcement_deliveries) and each guild's announcement channel on
// its Discord (the announce_* columns of hyzen_web_guild_discord). The site writes the announcements; the Hyzen Clan bot
// delivers them, writes back how it went and keeps the channel a guild picks with /anuncios.
// Tables and columns only exist once the site has migrated: until then every read finds nothing to do.

const NOT_MIGRATED = new Set(["42P01", "42703"]); // undefined table, undefined column
const NOW_UTC = "(now() AT TIME ZONE 'UTC')";

async function run(sql, params) {
  try {
    return await pool.query(sql, params);
  } catch (err) {
    if (NOT_MIGRATED.has(err.code)) return null;
    throw err;
  }
}

// Copies not delivered yet, oldest first, with the guild's channels (null discord_guild_id: the bot was taken out).
export async function pendingDeliveries(limit = 25) {
  const result = await run(
    `SELECT dl.id, dl.guild_id, dl.attempts,
            a.title, a.message,
            d.discord_guild_id, d.announce_channel_id, d.notice_channel_id
       FROM hyzen_web_guild_announcement_deliveries dl
       JOIN hyzen_web_guild_announcements a ON a.id = dl.announcement_id
       LEFT JOIN hyzen_web_guild_discord d ON d.guild_id = dl.guild_id
      WHERE dl.sent_at IS NULL AND dl.failed_reason IS NULL
      ORDER BY dl.id
      LIMIT $1`,
    [limit],
  );
  return result?.rows ?? [];
}

export async function markDelivered(deliveryId, deliveredTo) {
  await run(
    `UPDATE hyzen_web_guild_announcement_deliveries
        SET sent_at = ${NOW_UTC}, delivered_to = $2, attempts = attempts + 1
      WHERE id = $1`,
    [deliveryId, deliveredTo],
  );
}

export async function markFailed(deliveryId, reason) {
  await run(
    `UPDATE hyzen_web_guild_announcement_deliveries SET failed_reason = left($2, 255), attempts = attempts + 1 WHERE id = $1`,
    [deliveryId, reason],
  );
}

// One more try that didn't work; returns how many there have been.
export async function countAttempt(deliveryId) {
  const result = await run(
    `UPDATE hyzen_web_guild_announcement_deliveries SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts`,
    [deliveryId],
  );
  return result?.rows[0]?.attempts ?? 0;
}

// The channel picked with /anuncios in this Discord server; false when the server isn't tied to a guild (or the site
// hasn't migrated yet).
export async function setAnnounceChannel(discordGuildId, channelId, channelName) {
  const result = await run(
    `UPDATE hyzen_web_guild_discord
        SET announce_channel_id = $2, announce_channel_name = left($3, 100), updated_at = ${NOW_UTC}
      WHERE discord_guild_id = $1`,
    [discordGuildId, channelId, channelName],
  );
  return (result?.rowCount ?? 0) > 0;
}

// The channel is gone or the bot can't post in it any more: forget it, so announcements go to the notice channel.
export async function clearAnnounceChannel(guildId) {
  await run(
    `UPDATE hyzen_web_guild_discord
        SET announce_channel_id = NULL, announce_channel_name = NULL, updated_at = ${NOW_UTC}
      WHERE guild_id = $1`,
    [guildId],
  );
}
