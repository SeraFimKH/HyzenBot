import { pool } from "./pool.js";

// The picture the game's anticheat (HyzenAntiCheat) draws when it bans on its own: its proof (what it saw, in charts),
// written to hyzen_anticheat_proofs just before the ban. Read by services/punishmentFeed.js to attach it to the ban's
// post. Until a game server has run the anticheat's V3 migration the table doesn't exist, and no ban has one.

const UNDEFINED_TABLE = "42P01";
// The picture is saved a moment before the ban; this window finds it without picking another ban's.
const BEFORE_SECONDS = 300;
const AFTER_SECONDS = 60;

// The PNG (a Buffer) of the anticheat's ban of this player at punishedAt, or null.
export async function findAntiCheatProof(playerId, punishedAt) {
  try {
    const result = await pool.query(
      `SELECT image, check_id
       FROM hyzen_anticheat_proofs
       WHERE player_id = $1 AND action = 'ban'
         AND created_at BETWEEN $2::timestamptz - make_interval(secs => $3) AND $2::timestamptz + make_interval(secs => $4)
       ORDER BY created_at DESC
       LIMIT 1`,
      [playerId, punishedAt, BEFORE_SECONDS, AFTER_SECONDS],
    );
    return result.rows[0] ?? null;
  } catch (err) {
    if (err.code === UNDEFINED_TABLE) return null;
    throw err;
  }
}
