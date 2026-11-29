import { pool } from "./pool.js";

// HyzenWeb's affiliates (the site's admin → Afiliados), read by services/affiliatePayouts.js and
// services/affiliateWithdrawals.js:
// - hyzen_web_affiliate_payouts — what the staff paid an affiliate by Pix, with the receipt (opened on the site by
//   receipt_token). discord_status 'pending' is the site asking for it to reach the affiliate on Discord.
// - hyzen_web_affiliate_withdrawals — the affiliates' requests to be paid: pending, then paid (payout_id) or cancelled.
// The site writes UTC in columns without a time zone, so dates are read as epoch seconds. Until the site has migrated
// the tables (or the receipt columns) aren't there: the callers see the error and wait.

const AFFILIATE = `
  JOIN hyzen_web_affiliates a ON a.id = w.affiliate_id
  JOIN hyzen_players pl ON pl.id = a.player_id`;

const WITHDRAWAL_COLUMNS = `
  w.id::text AS id, w.amount_cents, w.status, w.affiliate_id::text AS affiliate_id, a.player_id, pl.name AS player_name,
  EXTRACT(EPOCH FROM (w.requested_at AT TIME ZONE 'UTC'))::bigint AS requested_epoch,
  EXTRACT(EPOCH FROM (w.due_at AT TIME ZONE 'UTC'))::bigint AS due_epoch`;

// The payments waiting to be delivered, oldest first. requested_key is when the site asked (as text, compared back
// exactly when writing the result).
export async function findPayoutsToDeliver(limit) {
  const result = await pool.query(
    `SELECT p.id::text AS id, p.amount_cents, p.note, p.pix_key, p.pix_name, p.pix_txid, p.receipt_token, p.receipt_mime,
            EXTRACT(EPOCH FROM (p.paid_at AT TIME ZONE 'UTC'))::bigint AS paid_epoch,
            p.discord_requested_at::text AS requested_key,
            a.player_id, pl.name AS player_name, w.id::text AS withdrawal_id
     FROM hyzen_web_affiliate_payouts p
     JOIN hyzen_web_affiliates a ON a.id = p.affiliate_id
     JOIN hyzen_players pl ON pl.id = a.player_id
     LEFT JOIN hyzen_web_affiliate_withdrawals w ON w.payout_id = p.id
     WHERE p.discord_status = 'pending'
     ORDER BY p.id
     LIMIT $1`,
    [limit],
  );
  return result.rows;
}

// How the delivery went: sent, no_link or failed. Only while the site hasn't asked again since the request read.
export async function markPayoutDelivery(id, requestedKey, status, error = null) {
  await pool.query(
    `UPDATE hyzen_web_affiliate_payouts
     SET discord_status = $3::varchar, discord_error = $4::varchar,
         discord_sent_at = CASE WHEN $3::varchar = 'sent' THEN (now() AT TIME ZONE 'UTC') ELSE discord_sent_at END
     WHERE id = $1 AND discord_requested_at::text = $2`,
    [id, requestedKey, status, error],
  );
}

export async function latestWithdrawalId() {
  const result = await pool.query(`SELECT COALESCE(max(id), 0)::text AS id FROM hyzen_web_affiliate_withdrawals`);
  return result.rows[0].id;
}

// Requests made after `afterId`, oldest first.
export async function findWithdrawalsAfter(afterId, limit) {
  const result = await pool.query(
    `SELECT ${WITHDRAWAL_COLUMNS} FROM hyzen_web_affiliate_withdrawals w ${AFFILIATE}
     WHERE w.id > $1 ORDER BY w.id LIMIT $2`,
    [afterId, limit],
  );
  return result.rows;
}

// Every request still waiting for the Pix (the first sweep ever posts these).
export async function findPendingWithdrawals() {
  const result = await pool.query(
    `SELECT ${WITHDRAWAL_COLUMNS} FROM hyzen_web_affiliate_withdrawals w ${AFFILIATE}
     WHERE w.status = 'pending' ORDER BY w.id`,
  );
  return result.rows;
}

// Of these requests, the ones the staff already handled: paid (with the payment) or cancelled (with the reason).
export async function findHandledWithdrawals(ids) {
  if (!ids.length) return [];
  const result = await pool.query(
    `SELECT w.id::text AS id, w.status, w.reason, u.name AS staff_name, p.id::text AS payout_id,
            EXTRACT(EPOCH FROM (p.paid_at AT TIME ZONE 'UTC'))::bigint AS paid_epoch
     FROM hyzen_web_affiliate_withdrawals w
     LEFT JOIN users u ON u.id = w.handled_by
     LEFT JOIN hyzen_web_affiliate_payouts p ON p.id = w.payout_id
     WHERE w.id = ANY($1::bigint[]) AND w.status <> 'pending'`,
    [ids],
  );
  return result.rows;
}
