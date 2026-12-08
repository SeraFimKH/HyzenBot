import Redis from "ioredis";
import { config } from "../config.js";

// Lazy connect — most commands never touch Redis at all (only /perfil's online-status check does), so there's
// no reason to hold the connection open (or fail startup) if Redis happens to be down.
export const redis = new Redis({ ...config.redis, lazyConnect: true, maxRetriesPerRequest: 1 });

redis.on("error", (err) => {
  console.error("[redis] connection error", err.message);
});

// Mirrors HyzenCore's RedisManager#getPresence (hyzen:presence:{playerId}, a hash with server/world/status/
// since) — a missing/expired key means offline, the same 60s TTL safety net the Java side relies on.
export async function getPresence(playerId) {
  try {
    if (redis.status === "wait") await redis.connect();
    const presence = await redis.hgetall(`hyzen:presence:${playerId}`);
    return Object.keys(presence).length ? presence : null;
  } catch (err) {
    console.error("[redis] failed to read presence", err.message);
    return null;
  }
}

// No aggregate counter exists on the Java side (HyzenCore only ever writes one hyzen:presence:{playerId} hash
// per online player, see getPresence above) — SCAN (not KEYS) so this never blocks Redis even with thousands
// of players online. Returns null (not 0) on failure so callers can tell "nobody online" apart from
// "couldn't ask" and word the reply accordingly.
// Which of these players are online right now (a presence key each), for the Hyzen Clan bot's /guilda. An empty set when
// Redis can't be asked: they just show without the online mark.
export async function getOnlinePlayerIds(playerIds) {
  const online = new Set();
  if (!playerIds.length) return online;
  try {
    if (redis.status === "wait") await redis.connect();
    const pipeline = redis.pipeline();
    for (const id of playerIds) pipeline.exists(`hyzen:presence:${id}`);
    const results = await pipeline.exec();
    results.forEach(([err, exists], index) => {
      if (!err && exists === 1) online.add(playerIds[index]);
    });
  } catch (err) {
    console.error("[redis] failed to read who is online", err.message);
  }
  return online;
}

export async function getOnlinePlayerCount() {
  try {
    if (redis.status === "wait") await redis.connect();
    let cursor = "0";
    let count = 0;
    do {
      const [nextCursor, keys] = await redis.scan(cursor, "MATCH", "hyzen:presence:*", "COUNT", 200);
      cursor = nextCursor;
      count += keys.length;
    } while (cursor !== "0");
    return count;
  } catch (err) {
    console.error("[redis] failed to count online players", err.message);
    return null;
  }
}

const SERVER_KEY_PREFIX = "hyzen:server:";

// Mirrors HyzenCore's NetworkStatusManager#beat: every running server keeps a hyzen:server:{server-name} hash
// (status ONLINE/MAINTENANCE, players, maxPlayers, startedAt) alive with a 30s TTL — a server that stopped or
// crashed is simply not there anymore. Returns [] when no server is up and null (not []) when Redis couldn't be
// asked, so the caller can tell "offline" apart from "couldn't ask". Not logged here: this is polled every few
// seconds, services/serverStatus.js logs once when Redis goes away and once when it's back.
export async function getServerHeartbeats() {
  try {
    if (redis.status === "wait") await redis.connect();
    const keys = new Set();
    let cursor = "0";
    do {
      const [nextCursor, found] = await redis.scan(cursor, "MATCH", `${SERVER_KEY_PREFIX}*`, "COUNT", 100);
      cursor = nextCursor;
      for (const key of found) keys.add(key);
    } while (cursor !== "0");

    const servers = [];
    for (const key of [...keys].sort()) {
      const fields = await redis.hgetall(key);
      if (!Object.keys(fields).length) continue; // expired between the scan and the read
      servers.push({
        name: key.slice(SERVER_KEY_PREFIX.length),
        status: fields.status,
        players: Number(fields.players) || 0,
        maxPlayers: Number(fields.maxPlayers) || 0,
        startedAt: Number(fields.startedAt) || null,
      });
    }
    return servers;
  } catch {
    return null;
  }
}

const NETWORK_STATUS_CHANNEL = "hyzen:network-status";

// HyzenCore (NetworkStatusManager) subscribes to this channel and reads hyzen_network_status again on any
// message — it's what makes a maintenance turned on from Discord kick non-staff players right away instead of
// within the ~30s each server takes to re-read the row by itself. Same "logged, not thrown" as publishStaffAction:
// the new status is already saved in Postgres either way.
export async function publishNetworkStatus(payload) {
  try {
    if (redis.status === "wait") await redis.connect();
    await redis.publish(NETWORK_STATUS_CHANNEL, JSON.stringify(payload));
  } catch (err) {
    console.error("[redis] failed to publish network status", err.message);
  }
}

const TAG_ACTIONS_CHANNEL = "hyzen:tag-actions";

// HyzenTags (RedisTagActionListener) owns hyzen_player_tags and takes every write from outside through this channel —
// the same way the site gives and takes tags. Resolves to false when Redis didn't take the message: unlike the
// channels above, nothing was saved anywhere else, so the caller has to say it didn't work.
export async function publishTagAction(payload) {
  try {
    if (redis.status === "wait") await redis.connect();
    await redis.publish(TAG_ACTIONS_CHANNEL, JSON.stringify(payload));
    return true;
  } catch (err) {
    console.error("[redis] failed to publish tag action", err.message);
    return false;
  }
}

const STAFF_ACTIONS_CHANNEL = "hyzen:staff-actions";

// HyzenStaff (Java) subscribes to this same channel (RedisStaffActionListener) so a punishment issued here
// takes effect immediately on whichever server the target happens to already be online on — without this,
// /ban, /mute, /kick and /warn only ever take effect on the target's NEXT login (the join-time DB check
// HyzenStaff already does). A publish failure (e.g. Redis down) is logged, not thrown — the punishment is
// still recorded in Postgres either way, just without the live kick/message.
export async function publishStaffAction(payload) {
  try {
    if (redis.status === "wait") await redis.connect();
    await redis.publish(STAFF_ACTIONS_CHANNEL, JSON.stringify(payload));
  } catch (err) {
    console.error("[redis] failed to publish staff action", err.message);
  }
}
