import { pool } from "./pool.js";

// Everything /infoplayer shows about one player, read from the network's own tables: the game's (HyzenCore, HyzenPerm,
// HyzenTags, HyzenGuild, HyzenFriend, HyzenStaff, HyzenTempo, HyzenCosmetics, HyzenCudex, HyzenTraining, HyzenRank),
// the proxy's record of every entry (HyzenFicha, hyzen_connections) and the site's shop. A table a plugin hasn't
// created on this database yet just reads as empty.

const UNDEFINED_TABLE = "42P01";

// An entry with no known address hashes to "sem-ip:<uuid>": one account's only, never a shared network.
const NO_IP = "sem-ip:%";
const LINKED_LIMIT = 15;
const LIST_LIMIT = 6;

async function rows(sql, params) {
  try {
    return (await pool.query(sql, params)).rows;
  } catch (err) {
    if (err.code === UNDEFINED_TABLE) return [];
    throw err;
  }
}

async function row(sql, params) {
  return (await rows(sql, params))[0] ?? null;
}

const int = (value) => Number(value ?? 0);

// A player's entries: the ones linked to their id plus the ones not linked yet that carry their name (the proxy links
// them when the player leaves). Same reading as the site and the in-game record.
const MINE = "(c.player_id = $1 OR (c.player_id IS NULL AND LOWER(c.name) = LOWER($2)))";

// --- Account

export async function findAccount(player) {
  const [groups, nick, tags, link, beta, display] = await Promise.all([
    rows(
      `SELECT g.name, g.alias, g.weight, r.expires_at
       FROM hyzen_player_ranks r JOIN hyzen_groups g ON g.id = r.group_id
       WHERE r.player_id = $1 AND (r.expires_at IS NULL OR r.expires_at > now())
       ORDER BY g.weight DESC, g.name`,
      [player.id],
    ),
    row(`SELECT nick, updated_at FROM hyzen_player_nicks WHERE player_id = $1`, [player.id]),
    rows(
      `SELECT t.label, t.key, pt.is_active
       FROM hyzen_player_tags pt JOIN hyzen_tags t ON t.id = pt.tag_id
       WHERE pt.player_id = $1
       ORDER BY pt.is_active DESC, t.position NULLS LAST, t.label`,
      [player.id],
    ),
    row(`SELECT discord_id, linked_at FROM hyzen_auth_links WHERE player_id = $1`, [player.id]),
    row(`SELECT granted_at, granted_by FROM hyzen_beta_grants WHERE LOWER(name) = LOWER($1)`, [player.name]),
    row(`SELECT prefix, suffix FROM hyzen_player_display WHERE player_id = $1`, [player.id]),
  ]);
  return {
    groups,
    nick: nick?.nick || null,
    tags: tags.map((tag) => ({ label: tag.label, key: tag.key, active: tag.is_active })),
    discordId: link?.discord_id ?? null,
    linkedAt: link?.linked_at ?? null,
    beta,
    display,
  };
}

// --- Time played (HyzenTempo counts active minutes; the play sessions count connected time per server)

export async function findActivity(playerId) {
  const [tempo, days, servers] = await Promise.all([
    row(`SELECT total_minutes FROM hyzen_tempo WHERE player_id = $1`, [playerId]),
    row(
      `SELECT COALESCE(SUM(minutes) FILTER (WHERE day > CURRENT_DATE - 7), 0) AS week,
              COALESCE(SUM(minutes) FILTER (WHERE day > CURRENT_DATE - 30), 0) AS month,
              COUNT(*) FILTER (WHERE day > CURRENT_DATE - 30 AND minutes > 0) AS active_days
       FROM hyzen_tempo_days WHERE player_id = $1`,
      [playerId],
    ),
    rows(
      `SELECT server, COUNT(*) AS stays,
              SUM(EXTRACT(EPOCH FROM (COALESCE(left_at, last_seen) - joined_at))) AS seconds
       FROM hyzen_play_sessions
       WHERE player_id = $1 AND joined_at > now() - interval '30 days'
       GROUP BY server ORDER BY seconds DESC NULLS LAST`,
      [playerId],
    ),
  ]);
  return {
    totalMinutes: int(tempo?.total_minutes),
    weekMinutes: int(days?.week),
    monthMinutes: int(days?.month),
    activeDays: int(days?.active_days),
    servers: servers.map((s) => ({ server: s.server, stays: int(s.stays), seconds: int(s.seconds) })),
  };
}

// --- Connections (HyzenFicha)

export async function findConnections(player) {
  const params = [player.id, player.name];
  const [summary, last, flags, devices, networks] = await Promise.all([
    row(
      `SELECT COUNT(*) AS total,
              COUNT(*) FILTER (WHERE joined_at > now() - interval '30 days') AS recent,
              COUNT(DISTINCT ip_hash) FILTER (WHERE ip_hash NOT LIKE '${NO_IP}') AS networks,
              COUNT(DISTINCT COALESCE(device_id, device_os || '/' || COALESCE(device_model, ''))) AS devices,
              COUNT(*) FILTER (WHERE suspicious) AS suspicious,
              MIN(joined_at) AS first
       FROM hyzen_connections c WHERE ${MINE}`,
      params,
    ),
    row(`SELECT * FROM hyzen_connections c WHERE ${MINE} ORDER BY joined_at DESC LIMIT 1`, params),
    rows(
      `SELECT DISTINCT unnest(string_to_array(flags, ',')) AS flag
       FROM hyzen_connections c WHERE ${MINE} AND flags IS NOT NULL AND flags <> ''`,
      params,
    ),
    rows(
      `SELECT device_os, device_model, MAX(title_platform) AS title_platform, COUNT(*) AS entries,
              MAX(joined_at) AS last_seen, bool_or(suspicious) AS suspicious
       FROM hyzen_connections c WHERE ${MINE}
       GROUP BY device_os, device_model ORDER BY MAX(joined_at) DESC LIMIT ${LIST_LIMIT}`,
      params,
    ),
    rows(
      `SELECT c.ip_hash,
              (ARRAY_AGG(c.ip ORDER BY c.joined_at DESC) FILTER (WHERE c.ip IS NOT NULL))[1] AS ip,
              (ARRAY_AGG(c.city ORDER BY c.joined_at DESC))[1] AS city,
              (ARRAY_AGG(c.region ORDER BY c.joined_at DESC))[1] AS region,
              (ARRAY_AGG(c.country ORDER BY c.joined_at DESC))[1] AS country,
              COUNT(*) AS entries, MAX(c.joined_at) AS last_seen,
              (SELECT COUNT(DISTINCT LOWER(o.name)) FROM hyzen_connections o
                WHERE o.ip_hash = c.ip_hash AND LOWER(o.name) <> LOWER($2)) AS others
       FROM hyzen_connections c
       WHERE ${MINE} AND c.ip_hash NOT LIKE '${NO_IP}'
       GROUP BY c.ip_hash ORDER BY MAX(c.joined_at) DESC LIMIT ${LIST_LIMIT}`,
      params,
    ),
  ]);
  return {
    summary: {
      total: int(summary?.total),
      recent: int(summary?.recent),
      networks: int(summary?.networks),
      devices: int(summary?.devices),
      suspicious: int(summary?.suspicious),
      first: summary?.first ?? null,
    },
    last,
    flags: flags.map((f) => f.flag),
    devices: devices.map((d) => ({ ...d, entries: int(d.entries) })),
    networks: networks.map((n) => ({ ...n, entries: int(n.entries), others: int(n.others) })),
  };
}

// Every other account that ever entered from one of this player's networks or devices, most recent first, with
// whether it's banned now.
export async function findLinkedAccounts(player) {
  const linked = await rows(
    `WITH mine AS (
       SELECT DISTINCT ip_hash, device_id FROM hyzen_connections
       WHERE player_id = $1 OR (player_id IS NULL AND LOWER(name) = LOWER($2))
     )
     SELECT MAX(c.player_id) AS player_id, MAX(c.name) AS name,
            bool_or(c.ip_hash IN (SELECT ip_hash FROM mine WHERE ip_hash NOT LIKE '${NO_IP}')) AS same_network,
            bool_or(c.device_id IN (SELECT device_id FROM mine WHERE device_id IS NOT NULL)) AS same_device,
            COUNT(*) AS entries, MAX(c.joined_at) AS last_seen
     FROM hyzen_connections c
     WHERE (c.ip_hash IN (SELECT ip_hash FROM mine WHERE ip_hash NOT LIKE '${NO_IP}')
            OR c.device_id IN (SELECT device_id FROM mine WHERE device_id IS NOT NULL))
       AND LOWER(c.name) <> LOWER($2) AND (c.player_id IS NULL OR c.player_id <> $1)
     GROUP BY LOWER(c.name)
     ORDER BY MAX(c.joined_at) DESC
     LIMIT ${LINKED_LIMIT}`,
    [player.id, player.name],
  );
  const ids = linked.map((l) => l.player_id).filter((id) => id !== null);
  const banned = new Set(
    ids.length === 0
      ? []
      : (
          await rows(
            `SELECT DISTINCT player_id FROM hyzen_punishments
             WHERE player_id = ANY($1::bigint[]) AND type IN ('BAN', 'TEMPBAN') AND revoked_at IS NULL
               AND (expires_at IS NULL OR expires_at > now())`,
            [ids],
          )
        ).map((b) => String(b.player_id)),
  );
  return linked.map((l) => ({
    name: l.name,
    playerId: l.player_id,
    sameNetwork: l.same_network,
    sameDevice: l.same_device,
    entries: int(l.entries),
    lastSeen: l.last_seen,
    banned: l.player_id !== null && banned.has(String(l.player_id)),
  }));
}

// --- Punishments, reports and investigations

export async function findDiscipline(playerId, historyLimit = 10) {
  const [counts, history, reports, lastReports, investigations] = await Promise.all([
    rows(`SELECT type, COUNT(*) AS n FROM hyzen_punishments WHERE player_id = $1 GROUP BY type`, [playerId]),
    rows(
      `SELECT p.type, p.reason, p.staff_id, p.server, p.created_at, p.expires_at, p.revoked_at,
              s.name AS staff_name, r.name AS revoked_by_name
       FROM hyzen_punishments p
       LEFT JOIN hyzen_players s ON s.id = p.staff_id
       LEFT JOIN hyzen_players r ON r.id = p.revoked_by
       WHERE p.player_id = $1
       ORDER BY p.created_at DESC LIMIT $2`,
      [playerId, historyLimit],
    ),
    row(
      `SELECT COUNT(*) FILTER (WHERE target_id = $1) AS received,
              COUNT(*) FILTER (WHERE target_id = $1 AND NOT resolved) AS open,
              COUNT(*) FILTER (WHERE reporter_id = $1) AS made
       FROM hyzen_reports WHERE target_id = $1 OR reporter_id = $1`,
      [playerId],
    ),
    rows(
      `SELECT r.reason, r.server, r.created_at, r.resolved, p.name AS reporter_name
       FROM hyzen_reports r LEFT JOIN hyzen_players p ON p.id = r.reporter_id
       WHERE r.target_id = $1 ORDER BY r.created_at DESC LIMIT 3`,
      [playerId],
    ),
    rows(`SELECT type, COUNT(*) AS n, MAX(created_at) AS last FROM hyzen_investigation_logs WHERE target_id = $1 GROUP BY type`, [playerId]),
  ]);
  return {
    counts: Object.fromEntries(counts.map((c) => [c.type, int(c.n)])),
    history,
    reports: { received: int(reports?.received), open: int(reports?.open), made: int(reports?.made) },
    lastReports,
    investigations: investigations.map((i) => ({ type: i.type, count: int(i.n), last: i.last })),
  };
}

// --- Game stats beyond hyzen_players (ranked BedWars, trainings, duels, multiplayer arenas, parkour)

export async function findGameStats(playerId) {
  const [ranks, peaks, tiers, training, duels, ffa, parkour] = await Promise.all([
    rows(`SELECT minigame, tier, division, rp, wins, losses, kills FROM hyzen_ranks WHERE player_id = $1`, [playerId]),
    rows(`SELECT minigame, peak_tier, peak_division FROM hyzen_rank_peak WHERE player_id = $1`, [playerId]),
    rows(`SELECT key, name FROM hyzen_rank_tiers`, []),
    row(
      `SELECT COUNT(DISTINCT training) AS trainings, COALESCE(SUM(plays), 0) AS plays,
              COALESCE(SUM(completions), 0) AS completions, COALESCE(SUM(total_ms), 0) AS total_ms
       FROM hyzen_training_stats WHERE player_id = $1`,
      [playerId],
    ),
    rows(
      `SELECT mode, elo, wins, losses, ranked_wins, ranked_losses, best_streak
       FROM hyzen_training_duel_stats WHERE player_id = $1 ORDER BY elo DESC LIMIT 6`,
      [playerId],
    ),
    rows(
      `SELECT mode, kills, deaths, best_streak FROM hyzen_training_ffa_stats
       WHERE player_id = $1 ORDER BY kills DESC LIMIT 6`,
      [playerId],
    ),
    row(`SELECT COUNT(*) AS parkours, COALESCE(SUM(completions), 0) AS completions FROM hyzen_parkour_completions WHERE player_id = $1`, [playerId]),
  ]);
  const tierName = Object.fromEntries(tiers.map((t) => [t.key, t.name]));
  const peakOf = Object.fromEntries(peaks.map((p) => [p.minigame, p]));
  return {
    ranks: ranks.map((r) => ({
      ...r,
      tierName: tierName[r.tier] ?? r.tier,
      peak: peakOf[r.minigame] ? { tierName: tierName[peakOf[r.minigame].peak_tier] ?? peakOf[r.minigame].peak_tier, division: peakOf[r.minigame].peak_division } : null,
    })),
    training: {
      trainings: int(training?.trainings),
      plays: int(training?.plays),
      completions: int(training?.completions),
      totalMs: int(training?.total_ms),
    },
    duels,
    ffa,
    parkour: { parkours: int(parkour?.parkours), completions: int(parkour?.completions) },
  };
}

// --- Money: the site's shop, cosmetics, pets and account actions (reset/transfer)

export async function findEconomy(playerId) {
  const [totals, purchases, cosmetics, cosmeticSpend, activeCosmetics, pets, accountActions] = await Promise.all([
    row(
      `SELECT COUNT(*) FILTER (WHERE status = 'approved') AS approved,
              COALESCE(SUM(price_cents) FILTER (WHERE status = 'approved'), 0) AS spent,
              COUNT(*) FILTER (WHERE status = 'pending' AND (expires_at IS NULL OR expires_at > now())) AS pending
       FROM hyzen_web_purchases WHERE player_id = $1 AND NOT test_mode`,
      [playerId],
    ),
    rows(
      `SELECT p.package_id, sp.name AS package_name, p.price_cents, p.status, p.payment_method, p.created_at, p.expires_at
       FROM hyzen_web_purchases p LEFT JOIN shop_packages sp ON sp.key = p.package_id
       WHERE p.player_id = $1 AND NOT p.test_mode
       ORDER BY p.created_at DESC LIMIT 5`,
      [playerId],
    ),
    row(
      `SELECT COUNT(*) FILTER (WHERE NOT rank_only) AS owned, COUNT(*) FILTER (WHERE rank_only) AS lent
       FROM hyzen_player_cosmetics WHERE player_id = $1`,
      [playerId],
    ),
    rows(`SELECT currency, COUNT(*) AS n, COALESCE(SUM(price), 0) AS total FROM hyzen_cosmetic_purchases WHERE player_id = $1 GROUP BY currency`, [playerId]),
    rows(
      `SELECT c.label, c.category FROM hyzen_player_cosmetics pc JOIN hyzen_cosmetics c ON c.id = pc.cosmetic_id
       WHERE pc.player_id = $1 AND pc.active ORDER BY c.category, c.label LIMIT 8`,
      [playerId],
    ),
    row(`SELECT COUNT(*) AS n FROM hyzen_cudex_player_pets WHERE player_id = $1`, [playerId]),
    rows(
      `SELECT type, actor, player_id, target_id, created_at FROM hyzen_account_actions
       WHERE player_id = $1 OR target_id = $1 ORDER BY created_at DESC LIMIT 3`,
      [playerId],
    ),
  ]);
  return {
    shop: { approved: int(totals?.approved), spentCents: int(totals?.spent), pending: int(totals?.pending) },
    purchases,
    cosmetics: { owned: int(cosmetics?.owned), lent: int(cosmetics?.lent), active: activeCosmetics },
    cosmeticSpend: cosmeticSpend.map((c) => ({ currency: c.currency, count: int(c.n), total: int(c.total) })),
    pets: int(pets?.n),
    accountActions,
  };
}

// --- Friends and guild

export async function findSocial(playerId) {
  const [guild, friendCount, friends] = await Promise.all([
    row(
      `SELECT g.name, g.tag, g.level, m.role, m.joined_at,
              (SELECT COUNT(*) FROM hyzen_guild_members x WHERE x.guild_id = g.id) AS members
       FROM hyzen_guild_members m JOIN hyzen_guilds g ON g.id = m.guild_id
       WHERE m.player_id = $1`,
      [playerId],
    ),
    row(`SELECT COUNT(*) AS n FROM hyzen_friendships WHERE player_a_id = $1 OR player_b_id = $1`, [playerId]),
    rows(
      `SELECT p.name FROM hyzen_friendships f
       JOIN hyzen_players p ON p.id = CASE WHEN f.player_a_id = $1 THEN f.player_b_id ELSE f.player_a_id END
       WHERE f.player_a_id = $1 OR f.player_b_id = $1
       ORDER BY f.created_at DESC LIMIT 12`,
      [playerId],
    ),
  ]);
  return {
    guild: guild ? { ...guild, members: int(guild.members) } : null,
    friendCount: int(friendCount?.n),
    friends: friends.map((f) => f.name),
  };
}

// What the overview needs from the other pages: the warnings and the last entry, without reading whole pages.
export async function findAlerts(player) {
  const [connections, last, linked, reports] = await Promise.all([
    row(`SELECT COUNT(*) FILTER (WHERE suspicious) AS suspicious FROM hyzen_connections c WHERE ${MINE}`, [player.id, player.name]),
    row(
      `SELECT device_os, device_model, city, region, country FROM hyzen_connections c WHERE ${MINE} ORDER BY joined_at DESC LIMIT 1`,
      [player.id, player.name],
    ),
    findLinkedAccounts(player),
    row(`SELECT COUNT(*) AS open FROM hyzen_reports WHERE target_id = $1 AND NOT resolved`, [player.id]),
  ]);
  return {
    last,
    suspicious: int(connections?.suspicious),
    linked: linked.length,
    linkedBanned: linked.filter((l) => l.banned).length,
    openReports: int(reports?.open),
  };
}
