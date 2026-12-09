import { pool } from "./pool.js";

// The guilds' requests for the Hyzen Clan bot (hyzen_web_guild_bot_requests, written by the site: the guild asks on its
// page, the staff answers in admin → Guildas). The bot only tells whoever asked what the staff decided, and marks it
// told (notified_at). Until the site has migrated there's nothing to read.

const NOT_MIGRATED = new Set(["42P01", "42703"]);

// Answered requests nobody was told about yet, oldest first, with the Discord account of who asked (or of the owner).
export async function unansweredReplies(limit = 20) {
  try {
    const result = await pool.query(
      `SELECT r.id, r.status, r.review_note, r.guild_id, g.name, g.tag, a.discord_id
         FROM hyzen_web_guild_bot_requests r
         JOIN hyzen_guilds g ON g.id = r.guild_id
         LEFT JOIN hyzen_auth_links a ON a.player_id = COALESCE(r.requested_by, g.owner_id)
        WHERE r.notified_at IS NULL
          AND r.reviewed_at IS NOT NULL
          AND r.status IN ('approved', 'denied', 'revoked')
        ORDER BY r.id
        LIMIT $1`,
      [limit],
    );
    return result.rows;
  } catch (err) {
    if (NOT_MIGRATED.has(err.code)) return [];
    throw err;
  }
}

export async function markReplied(requestId) {
  await pool.query(`UPDATE hyzen_web_guild_bot_requests SET notified_at = (now() AT TIME ZONE 'UTC') WHERE id = $1`, [requestId]);
}
