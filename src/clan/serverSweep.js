import { linkedServerIds } from "../database/clanGuilds.js";

// Hyzen Clan stays only in Discord servers tied to a guild (hyzen_web_guild_discord, written by the site when a guild's
// owner or a leader adds the bot from the guild's page). Every minute, a server that isn't tied is left: one it was
// added to with the bare invite link, one a guild unlinked on the site, one whose guild was deleted. A server it has just
// joined gets GRACE_MS first — the site ties it when Discord sends the person back, a moment after the bot is in.
// When the list can't be read (no table yet, the database is down), nobody is left.

const SWEEP_MS = 60_000;
const GRACE_MS = 10 * 60_000;

export function startServerSweep(client) {
  const run = () => sweep(client).catch((err) => console.error("[clan] Falha ao conferir os servidores:", err.message));
  run();
  setInterval(run, SWEEP_MS);
}

async function sweep(client) {
  const linked = await linkedServerIds();
  if (linked === null) return;
  for (const guild of client.guilds.cache.values()) {
    if (linked.has(guild.id) || Date.now() - guild.joinedTimestamp < GRACE_MS) continue;
    console.log(`[clan] Saindo de "${guild.name}" (${guild.id}): não é de nenhuma guilda.`);
    await guild.leave().catch((err) => console.error(`[clan] Não consegui sair de ${guild.id}:`, err.message));
  }
}
