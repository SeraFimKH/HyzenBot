import { pool } from "./pool.js";

// The entries into the network (HyzenFicha writes one hyzen_connections row each time a player joins through the proxy)
// of the players the staff marked as suspects on the site (hyzen_web_suspects, admin → player → Geral). Read by
// services/suspectJoinFeed.js. Either table may not exist yet (the proxy plugin or the site's migration never ran): then
// there is nothing to say.

const UNDEFINED_TABLE = "42P01";

async function query(sql, params, fallback) {
  try {
    return await pool.query(sql, params);
  } catch (err) {
    if (err.code === UNDEFINED_TABLE) return fallback;
    throw err;
  }
}

export async function latestConnectionId() {
  const result = await query(`SELECT COALESCE(max(id), 0)::text AS id FROM hyzen_connections`, [], { rows: [{ id: "0" }] });
  return result.rows[0].id;
}

// The suspects' entries with an id in (afterId, uptoId], oldest first (by the number: "ORDER BY id" would sort the text
// alias). An entry saved before the player had an id matches by name, as on the site. Never the IP. `stale` = too old
// to still announce (the bot was off).
export async function findSuspectJoins(afterId, uptoId, staleMinutes) {
  const result = await query(
    `SELECT c.id::text AS id, p.id::text AS player_id, p.name, c.device_os, c.device_model,
            c.input_mode, c.game_version, c.flags, c.suspicious, c.city, c.region, c.country, c.joined_at,
            c.joined_at < now() - make_interval(mins => $3) AS stale,
            s.reason, s.marked_by_name, s.created_at AS marked_at
     FROM hyzen_web_suspects s
     JOIN hyzen_players p ON p.id = s.player_id
     JOIN hyzen_connections c ON c.id > $1::bigint AND c.id <= $2::bigint
          AND (c.player_id = p.id OR (c.player_id IS NULL AND LOWER(c.name) = LOWER(p.name)))
     ORDER BY c.id`,
    [afterId, uptoId, staleMinutes],
    { rows: [] },
  );
  return result.rows;
}
