import { config } from "../config.js";
import { pool } from "./pool.js";

// The player's skin as their game sent it (hyzen_player_skins, kept by the HyzenCosmetics plugin), drawn by the site:
// Bedrock skins can't be fetched from the skin sites, which only know Java's.

const UNDEFINED_TABLE = "42P01";

// The player's skin file (classic-layout PNG), whether it's the slim model, and its hash; null when the game hasn't
// saved one yet (or the table isn't there yet: the game makes it).
export async function findSkin(playerId) {
  try {
    const result = await pool.query("SELECT image, slim, hash FROM hyzen_player_skins WHERE player_id = $1", [playerId]);
    const row = result.rows[0];
    return row ? { image: row.image, slim: row.slim === true, hash: row.hash } : null;
  } catch (err) {
    if (err.code === UNDEFINED_TABLE) return null;
    throw err;
  }
}

// The URL of the player's head on the site, or null when the site doesn't have their skin (yet). The skin's hash in the
// URL makes Discord fetch it again when the skin changes.
export async function skinHeadUrl(playerId, playerName) {
  let hash;
  try {
    const result = await pool.query("SELECT hash FROM hyzen_player_skins WHERE player_id = $1", [playerId]);
    hash = result.rows[0]?.hash;
  } catch (err) {
    if (err.code === UNDEFINED_TABLE) return null;
    throw err;
  }
  return hash ? skinImageUrl(playerName, "head", hash) : null;
}

// The site's drawing of the skin: "head" (256 px) or "body" (512 px tall), with the hash to bust Discord's cache.
export function skinImageUrl(playerName, kind, hash) {
  const size = kind === "body" ? "height=512" : "size=256";
  return `${config.siteUrl}/skin/${encodeURIComponent(playerName)}/${kind}.png?${size}&v=${hash.slice(0, 12)}`;
}
