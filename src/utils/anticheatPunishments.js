import { DISCORD_ORIGIN } from "../database/punishments.js";

// The punishments the game's anticheat (HyzenAntiCheat) gives on its own. hyzen_punishments keeps no staff member for
// them, like the console's, but their reason always says what they are (the plugin's messages.yml: punicao.motivo-tabela
// and punicao.motivo-autoclick). The site reads them the same way (HyzenWeb, Punishment::byAntiCheat).

// The name shown as whoever punished.
export const ANTICHEAT_STAFF = "AntiCheat";

const ANTICHEAT_REASONS = /\(detectado pelo anticheat\b|^Auto click \(mais de /iu;

// row: a hyzen_punishments row with staff_id, server and reason.
export function isAntiCheatPunishment(row) {
  return row.staff_id === null && row.server !== DISCORD_ORIGIN && ANTICHEAT_REASONS.test(row.reason ?? "");
}
