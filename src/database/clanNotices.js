import { pool } from "./pool.js";

// The staff's notices to guilds (hyzen_web_guild_notices, written by the site's admin → Guildas) and each guild's notice
// channel on its Discord (the notice_* columns of hyzen_web_guild_discord). The site writes the notices; the Hyzen Clan
// bot delivers them and writes back how it went, keeps the channel a guild picks with /avisos and counts the reminders
// sent to an owner whose guild has no channel yet.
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

// Notices not delivered yet, oldest first, with where each one can go.
export async function pendingNotices(limit = 10) {
  const result = await run(
    `SELECT n.id, n.guild_id, n.message, n.attempts,
            g.name, g.tag,
            d.discord_guild_id, d.notice_channel_id,
            a.discord_id AS owner_discord_id
       FROM hyzen_web_guild_notices n
       JOIN hyzen_guilds g ON g.id = n.guild_id
       LEFT JOIN hyzen_web_guild_discord d ON d.guild_id = n.guild_id
       LEFT JOIN hyzen_auth_links a ON a.player_id = g.owner_id
      WHERE n.sent_at IS NULL AND n.failed_reason IS NULL
      ORDER BY n.id
      LIMIT $1`,
    [limit],
  );
  return result?.rows ?? [];
}

export async function markDelivered(noticeId, deliveredTo) {
  await run(
    `UPDATE hyzen_web_guild_notices SET sent_at = ${NOW_UTC}, delivered_to = $2, attempts = attempts + 1 WHERE id = $1`,
    [noticeId, deliveredTo],
  );
}

export async function markFailed(noticeId, reason) {
  await run(`UPDATE hyzen_web_guild_notices SET failed_reason = left($2, 255), attempts = attempts + 1 WHERE id = $1`, [
    noticeId,
    reason,
  ]);
}

// One more try that didn't work; returns how many there have been.
export async function countAttempt(noticeId) {
  const result = await run(
    `UPDATE hyzen_web_guild_notices SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts`,
    [noticeId],
  );
  return result?.rows[0]?.attempts ?? 0;
}

// The channel picked with /avisos in this Discord server; false when the server isn't tied to a guild (or the site
// hasn't migrated yet).
export async function setNoticeChannel(discordGuildId, channelId, channelName) {
  const result = await run(
    `UPDATE hyzen_web_guild_discord
        SET notice_channel_id = $2, notice_channel_name = left($3, 100), updated_at = ${NOW_UTC}
      WHERE discord_guild_id = $1`,
    [discordGuildId, channelId, channelName],
  );
  return (result?.rowCount ?? 0) > 0;
}

// The channel is gone or the bot can't post in it any more: forget it, so the owner gets reminded to pick another.
export async function clearNoticeChannel(guildId) {
  await run(
    `UPDATE hyzen_web_guild_discord
        SET notice_channel_id = NULL, notice_channel_name = NULL, notice_reminders = 0, notice_reminded_at = NULL,
            updated_at = ${NOW_UTC}
      WHERE guild_id = $1`,
    [guildId],
  );
}

// Guild servers still without a notice channel that are due a reminder: tied at least `graceMinutes` ago, reminded
// fewer than `maxReminders` times, the last one at least `hoursBetween` hours ago.
export async function linksMissingChannel(maxReminders, hoursBetween, graceMinutes) {
  const result = await run(
    `SELECT d.guild_id, d.discord_guild_id, d.notice_reminders,
            g.name, g.tag,
            owner_link.discord_id AS owner_discord_id,
            linker_link.discord_id AS linker_discord_id
       FROM hyzen_web_guild_discord d
       JOIN hyzen_guilds g ON g.id = d.guild_id
       LEFT JOIN hyzen_auth_links owner_link ON owner_link.player_id = g.owner_id
       LEFT JOIN hyzen_auth_links linker_link ON linker_link.player_id = d.linked_by
      WHERE d.notice_channel_id IS NULL
        AND d.notice_reminders < $1
        AND (d.notice_reminded_at IS NULL OR d.notice_reminded_at < ${NOW_UTC} - make_interval(hours => $2))
        AND d.updated_at < ${NOW_UTC} - make_interval(mins => $3)`,
    [maxReminders, hoursBetween, graceMinutes],
  );
  return result?.rows ?? [];
}

export async function markReminded(guildId) {
  await run(
    `UPDATE hyzen_web_guild_discord SET notice_reminders = notice_reminders + 1, notice_reminded_at = ${NOW_UTC} WHERE guild_id = $1`,
    [guildId],
  );
}
