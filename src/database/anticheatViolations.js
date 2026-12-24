import { pool } from "./pool.js";

// What the game's anticheat (HyzenAntiCheat) writes for each violation (a check's buffer filled up), on every game
// server, into hyzen_anticheat_violations: who, where, which check, and the player's 0-100 suspicion score right after
// it. Read by services/anticheatFeed.js. The table comes with the anticheat's own migration: until a game server ran
// it, there are no violations.

const UNDEFINED_TABLE = "42P01";

async function query(sql, params, fallback) {
  try {
    return await pool.query(sql, params);
  } catch (err) {
    if (err.code === UNDEFINED_TABLE) return fallback;
    throw err;
  }
}

export async function latestViolationId() {
  const result = await query(`SELECT COALESCE(max(id), 0)::text AS id FROM hyzen_anticheat_violations`, [], { rows: [{ id: "0" }] });
  return result.rows[0].id;
}

// Violations after `afterId`, oldest first: by the number (a bare "ORDER BY id" would sort the text id, 10000 before
// 9999). `player_key` tells players apart when one has no id (not saved yet). `mode` is the check's mode then (the
// evidence's "modo": sensivel, ja-banido); the evidence's measurements and limits stay out, as in the game's alerts.
// `stale` = too old to still announce.
export async function findViolationsAfter(afterId, { staleMinutes, limit }) {
  const result = await query(
    `SELECT v.id::text AS id, v.player_id::text AS player_id,
            COALESCE(v.player_id::text, 'uuid:' || v.player_uuid::text) AS player_key, v.player_name, v.server, v.check_id,
            v.violation_level, v.score, v.ping, v.input_mode, v.evidence->>'modo' AS mode, v.created_at,
            v.created_at < now() - make_interval(mins => $2) AS stale
     FROM hyzen_anticheat_violations v
     WHERE v.id > $1::bigint
     ORDER BY v.id
     LIMIT $3`,
    [afterId, staleMinutes, limit],
    { rows: [] },
  );
  return result.rows;
}
