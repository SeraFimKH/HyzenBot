import { pool } from "./pool.js";
import { DISCORD_ORIGIN } from "./punishments.js";

// The proofs of punishments, posted by the staff on the site (admin → Punições → the punishment's page) into
// hyzen_web_punishment_proofs — HyzenWeb's own migration: a video or image kept on the site, opened by its token, or a
// link. Its timestamps are UTC without a zone, as Laravel writes them. Read by services/punishmentProofs.js.
// The table only exists once the site has migrated: until then there are no proofs, and no ban is called late
// (without the table the bot can't tell a proven ban from one that isn't).

const UNDEFINED_TABLE = "42P01";

async function webQuery(sql, params, fallback) {
  try {
    return await pool.query(sql, params);
  } catch (err) {
    if (err.code === UNDEFINED_TABLE) return fallback;
    throw err;
  }
}

// The same rule as the site's PunishmentProofService::asksForProof: a ban, not lifted, given by a person — a staff
// member in the game or on the site, or someone with the bot's /ban (no staff id when their Discord isn't linked).
const ASKS_FOR_PROOF = `p.type IN ('BAN', 'TEMPBAN') AND p.revoked_at IS NULL AND (p.staff_id IS NOT NULL OR p.server = '${DISCORD_ORIGIN}')`;

// 0 while the table doesn't exist: once the site migrates, its first proofs are still posted.
export async function latestProofId() {
  const result = await webQuery(`SELECT COALESCE(max(id), 0)::text AS id FROM hyzen_web_punishment_proofs`, [], { rows: [{ id: "0" }] });
  return result.rows[0].id;
}

// Rows after `afterId`, oldest first, with their punishment. `settled` = old enough to read safely; `stale` = too old
// to still announce.
export async function findProofsAfter(afterId, { settleSeconds, staleHours, limit }) {
  const result = await webQuery(
    `SELECT f.id::text AS id, f.punishment_id::text AS punishment_id, f.evidence_type, f.evidence_size, f.evidence_link,
            f.note, f.token, f.posted_by, f.created_at AT TIME ZONE 'UTC' AS created_at,
            p.player_id, p.type, p.reason, p.staff_id, p.server, p.created_at AS punished_at,
            f.created_at AT TIME ZONE 'UTC' <= now() - make_interval(secs => $2) AS settled,
            f.created_at AT TIME ZONE 'UTC' < now() - make_interval(hours => $3) AS stale
     FROM hyzen_web_punishment_proofs f
     JOIN hyzen_punishments p ON p.id = f.punishment_id
     WHERE f.id > $1
     ORDER BY f.id
     LIMIT $4`,
    [afterId, settleSeconds, staleHours, limit],
    { rows: [] },
  );
  return result.rows;
}

// Bans past their deadline with no proof, oldest first: written after `afterId` (the bans from before this check
// existed are never called late), out of time for at most `windowHours` (the bot off for days: too late to matter),
// and not among `skipIds` (the ones already warned about).
export async function findOverdueBans({ afterId, deadlineHours, windowHours, skipIds, limit }) {
  const result = await webQuery(
    `SELECT p.id::text AS id, p.player_id, p.type, p.reason, p.staff_id, p.server, p.created_at
     FROM hyzen_punishments p
     WHERE p.id > $1 AND ${ASKS_FOR_PROOF}
       AND p.created_at <= now() - make_interval(hours => $2::int)
       AND p.created_at > now() - make_interval(hours => $2::int + $3::int)
       AND NOT EXISTS (SELECT 1 FROM hyzen_web_punishment_proofs f WHERE f.punishment_id = p.id)
       AND NOT (p.id = ANY($5::bigint[]))
     ORDER BY p.id
     LIMIT $4`,
    [afterId, deadlineHours, windowHours, limit, skipIds],
    { rows: [] },
  );
  return result.rows;
}
