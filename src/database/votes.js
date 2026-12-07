import { pool } from "./pool.js";

// The vote system, read from HyzenVote's tables (the Lobby plugin writes them; the staff sets them in game with
// /votar config): the vote link, what a vote gives, and who voted the most this month (same SQL as /votar top in the
// game, Brazil's calendar).

const UNDEFINED_TABLE = "42P01";
const DEFAULT_LINK = "https://vote.hyzen.com.br";
const MONTH_START = "date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo'";

export class VoteTablesMissingError extends Error {}

async function query(sql, params) {
  try {
    return await pool.query(sql, params);
  } catch (err) {
    if (err.code === UNDEFINED_TABLE) throw new VoteTablesMissingError();
    throw err;
  }
}

// The page players are sent to, as a full https address (the setting is written as "vote.hyzen.com.br").
export async function voteLink() {
  try {
    const result = await query("SELECT value FROM hyzen_vote_settings WHERE key = 'link'");
    const link = (result.rows[0]?.value ?? "").trim();
    if (!link) return DEFAULT_LINK;
    return /^https?:\/\//i.test(link) ? link : `https://${link}`;
  } catch (err) {
    if (err instanceof VoteTablesMissingError) return DEFAULT_LINK;
    throw err;
  }
}

// [{ type, amount, name, command, item, chance }] in the game's order.
export async function voteRewards() {
  const result = await query("SELECT type, amount, item, command, name, chance FROM hyzen_vote_rewards ORDER BY position, id");
  return result.rows.map((row) => ({ ...row, amount: Number(row.amount), chance: Number(row.chance) }));
}

// [{ id, name, votes }] — who claimed the most votes this month.
export async function topVotersOfMonth(limit = 10) {
  const result = await query(
    `SELECT p.id, p.name, COUNT(*) AS votes FROM hyzen_votes v JOIN hyzen_players p ON p.id = v.player_id
     WHERE v.created_at >= ${MONTH_START}
     GROUP BY p.id, p.name ORDER BY votes DESC, MAX(v.created_at) ASC LIMIT $1`,
    [limit],
  );
  return result.rows.map((row) => ({ id: Number(row.id), name: row.name, votes: Number(row.votes) }));
}

// How many votes one player claimed this month.
export async function votesThisMonth(playerId) {
  const result = await query(`SELECT COUNT(*) AS votes FROM hyzen_votes WHERE player_id = $1 AND created_at >= ${MONTH_START}`, [
    playerId,
  ]);
  return Number(result.rows[0]?.votes ?? 0);
}
