import { pool } from "./pool.js";
import { publishNetworkStatus } from "./redis.js";
import { StatusTableMissingError } from "./networkStatus.js";

// Mirrors HyzenCore/migrations/V9__create_hyzen_server_maintenance.sql — a row for each server in maintenance by itself
// (the whole network's maintenance is hyzen_network_status). The game writes the same table with /manutencao servidor.
// The key is the server's name in lowercase, as in the proxy's list and the heartbeats (hyzen:server:{name}). The Redis
// message makes every server apply it right away (they read the table again every ~30s anyway).
export const SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]{1,32}$/;
export const MAX_SERVER_REASON_LENGTH = 200;
// hyzen_server_maintenance.changed_by is a VARCHAR(64).
const MAX_AUTHOR_LENGTH = 64;
const UNDEFINED_TABLE = "42P01";
const DISCORD_ORIGIN = "Discord";

async function query(sql, params) {
  try {
    return await pool.query(sql, params);
  } catch (err) {
    if (err.code === UNDEFINED_TABLE) throw new StatusTableMissingError();
    throw err;
  }
}

export async function listServerMaintenance() {
  const result = await query("SELECT server, name, reason, changed_by, changed_at FROM hyzen_server_maintenance ORDER BY server");
  return result.rows.map((row) => ({
    key: row.server,
    name: row.name,
    reason: row.reason || null,
    changedBy: row.changed_by || null,
    changedAt: row.changed_at ? new Date(row.changed_at).getTime() : null,
  }));
}

// Resolves to true when the server went into maintenance now, false when it already was (only the reason changed).
export async function setServerMaintenance(name, reason, changedBy) {
  const trimmed = name.trim();
  const result = await query(
    `INSERT INTO hyzen_server_maintenance (server, name, reason, changed_by, changed_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (server) DO UPDATE SET name = EXCLUDED.name, reason = EXCLUDED.reason,
       changed_by = EXCLUDED.changed_by, changed_at = now()
     RETURNING (xmax = 0) AS inserted`,
    [trimmed.toLowerCase(), trimmed, reason?.trim().slice(0, MAX_SERVER_REASON_LENGTH) || null, changedBy.slice(0, MAX_AUTHOR_LENGTH)],
  );
  await publishNetworkStatus({ servers: true, server: DISCORD_ORIGIN });
  return result.rows[0]?.inserted === true;
}

// Resolves to false when the server wasn't in maintenance.
export async function clearServerMaintenance(name) {
  const result = await query("DELETE FROM hyzen_server_maintenance WHERE server = $1", [name.trim().toLowerCase()]);
  if (result.rowCount > 0) await publishNetworkStatus({ servers: true, server: DISCORD_ORIGIN });
  return result.rowCount > 0;
}
