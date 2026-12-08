import { pool } from "./pool.js";

// The game's guilds (HyzenGuild's hyzen_guilds and hyzen_guild_members) as the Hyzen Clan bot shows them, and the
// Discord server each guild added the bot to: hyzen_web_guild_discord, written by the site when the guild's owner or a
// leader adds the bot from the guild's page (HyzenWeb GuildDiscordController). Read-only.
// That table only exists once the site has migrated: until then linkedServerIds() says "don't know" (null), so the bot
// never leaves a server for lack of it.

const UNDEFINED_TABLE = "42P01";

// A guild with its owner's name and how many members it has.
const GUILD_SELECT = `
  SELECT g.id, g.name, g.tag, g.description, g.is_public, g.level, g.created_at,
         o.name AS owner_name, o.display_name AS owner_display_name,
         (SELECT count(*)::int FROM hyzen_guild_members m WHERE m.guild_id = g.id) AS member_count
    FROM hyzen_guilds g
    LEFT JOIN hyzen_players o ON o.id = g.owner_id`;

export async function findGuildByDiscordServer(discordGuildId) {
  try {
    const result = await pool.query(
      `${GUILD_SELECT}
        JOIN hyzen_web_guild_discord d ON d.guild_id = g.id
       WHERE d.discord_guild_id = $1`,
      [discordGuildId],
    );
    return result.rows[0] || null;
  } catch (err) {
    if (err.code === UNDEFINED_TABLE) return null;
    throw err;
  }
}

// By name, or by tag as players read it (older tags may still carry § colour codes).
export async function findGuildByNameOrTag(text) {
  const result = await pool.query(
    `${GUILD_SELECT}
      WHERE LOWER(g.name) = LOWER($1) OR LOWER(regexp_replace(g.tag, '§.', '', 'g')) = LOWER($1)
      ORDER BY (LOWER(g.name) = LOWER($1)) DESC
      LIMIT 1`,
    [text],
  );
  return result.rows[0] || null;
}

export async function listGuildMembers(guildId) {
  const result = await pool.query(
    `SELECT m.player_id, m.role, m.joined_at, p.name, p.display_name
       FROM hyzen_guild_members m
       JOIN hyzen_players p ON p.id = m.player_id
      WHERE m.guild_id = $1
      ORDER BY m.joined_at`,
    [guildId],
  );
  return result.rows;
}

// The Discord servers tied to a guild, or null when that can't be read right now (no table yet, the database is down).
export async function linkedServerIds() {
  try {
    const result = await pool.query(`SELECT discord_guild_id FROM hyzen_web_guild_discord`);
    return new Set(result.rows.map((row) => row.discord_guild_id));
  } catch (err) {
    if (err.code !== UNDEFINED_TABLE) console.error("[clan] Falha ao ler os servidores vinculados:", err.message);
    return null;
  }
}
