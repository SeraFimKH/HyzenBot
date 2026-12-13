import { getNetworkStatus, StatusMode } from "../database/networkStatus.js";
import { getServerHeartbeats } from "../database/redis.js";
import { listServerMaintenance } from "../database/serverMaintenance.js";

/**
 * Every server the staff can put in maintenance by itself: the ones running (their heartbeat in Redis) and the ones
 * still in maintenance while stopped. Throws StatusTableMissingError before the HyzenCore with the table has started.
 *   servers         [{ key, name, running, players, maintenance: { reason, changedBy, changedAt } | null }], by name
 *   redisOk         false when Redis couldn't be asked (only the servers in maintenance are listed then)
 *   networkClosed   the whole network is in maintenance (Definir Status do Servidor), which closes every server anyway
 */
export async function getServerMaintenanceOverview() {
  const [rows, heartbeats, network] = await Promise.all([listServerMaintenance(), getServerHeartbeats(), getNetworkStatus()]);
  const servers = new Map();
  for (const heartbeat of heartbeats || []) {
    const key = heartbeat.name.toLowerCase();
    servers.set(key, { key, name: heartbeat.name, running: true, players: heartbeat.players, maintenance: null });
  }
  for (const row of rows) {
    const server = servers.get(row.key) ?? { key: row.key, name: row.name, running: false, players: 0 };
    servers.set(row.key, { ...server, maintenance: { reason: row.reason, changedBy: row.changedBy, changedAt: row.changedAt } });
  }
  return {
    servers: [...servers.values()].sort((a, b) => a.name.localeCompare(b.name)),
    redisOk: heartbeats !== null,
    networkClosed: network.mode === StatusMode.MAINTENANCE,
  };
}
