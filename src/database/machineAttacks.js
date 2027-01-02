import { pool } from "./pool.js";

// The attacks on the machine, as hyzen-machine-agent (the site's tools/machine-agent) records them in
// hyzen_web_machine_attacks: one row per attack, updated every 10 s while it lasts, ended_at set when it is over. Read
// by services/machineAttackFeed.js. The table may not exist yet (the site's migration never ran): then there is nothing
// to say. Never the addresses: those stay on the site.

const UNDEFINED_TABLE = "42P01";

async function query(sql, params, fallback) {
  try {
    return await pool.query(sql, params);
  } catch (err) {
    if (err.code === UNDEFINED_TABLE) return fallback;
    throw err;
  }
}

// The times go out as epoch milliseconds: node-postgres would read a zoneless timestamp in the bot's own time zone.
const COLUMNS = `a.id::text AS id, (extract(epoch from a.started_at) * 1000)::bigint::text AS started_ms,
  (extract(epoch from a.ended_at) * 1000)::bigint::text AS ended_ms, a.kinds, a.peak_http_rps, a.peak_blocked_ps, a.peak_game_pps,
  a.peak_syn_pps, a.peak_rx_mbps, a.peak_rx_pps, a.peak_cpu, a.requests::text AS requests, a.unique_ips, a.banned,
  a.started_at < now() at time zone 'utc' - make_interval(mins => $2) AS stale`;

export async function latestAttackId() {
  const result = await query(`SELECT COALESCE(max(id), 0)::text AS id FROM hyzen_web_machine_attacks`, [], { rows: [{ id: "0" }] });
  return result.rows[0].id;
}

// The attacks after the watermark, oldest first (ORDER BY the real column: the text alias would sort "10" before "9").
// The site keeps its times in UTC without a zone.
export async function attacksAfter(afterId, staleMinutes) {
  const result = await query(
    `SELECT ${COLUMNS} FROM hyzen_web_machine_attacks a WHERE a.id > $1::bigint ORDER BY a.id LIMIT 20`,
    [afterId, staleMinutes],
    { rows: [] },
  );
  return result.rows;
}

// The attacks the feed is still following (by id), as they are now.
export async function attacksByIds(ids) {
  if (!ids.length) return [];
  const result = await query(
    `SELECT ${COLUMNS} FROM hyzen_web_machine_attacks a WHERE a.id = ANY($1::bigint[]) ORDER BY a.id`,
    [ids, 0],
    { rows: [] },
  );
  return result.rows;
}
