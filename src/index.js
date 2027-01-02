import { Client, GatewayIntentBits, Partials } from "discord.js";
import { config } from "./config.js";
import { loadCommands } from "./handlers/loadCommands.js";
import { loadEvents } from "./handlers/loadEvents.js";
import { pool } from "./database/pool.js";
import { startGameEventsListener } from "./services/gameEvents.js";
import { startExpirySweep } from "./services/expirySweep.js";
import { startPunishmentFeed } from "./services/punishmentFeed.js";
import { startReportFeed } from "./services/reportFeed.js";
import { startProofFeed } from "./services/punishmentProofs.js";
import { startAnticheatFeed } from "./services/anticheatFeed.js";
import { startSuspectJoinFeed } from "./services/suspectJoinFeed.js";
import { startMachineAttackFeed } from "./services/machineAttackFeed.js";
import { startAffiliatePayouts } from "./services/affiliatePayouts.js";
import { startAffiliateWithdrawals } from "./services/affiliateWithdrawals.js";
import { startClanBot } from "./clan/index.js";
import { startBotRequestReplies } from "./clan/botRequestReplies.js";

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildInvites,
  ],
  partials: [Partials.Channel],
});

// A Discord call held back by a rate limit for a while is logged, so a slow panel or command can be traced to it.
client.rest.on("rateLimited", (info) => {
  if (info.timeToReset < 5_000) return;
  console.warn(`[rest] esperando o limite do Discord: ${info.method} ${info.route} por ${Math.round(info.timeToReset / 1000)}s${info.global ? " (global)" : ""}`);
});

await loadCommands(client);
await loadEvents(client);

client.login(config.token).catch((err) => {
  console.error("[index] Falha ao logar o bot. Verifique se DISCORD_TOKEN em .env está correto.", err);
  process.exit(1);
});

startGameEventsListener(client);
startExpirySweep(client);
startPunishmentFeed(client);
startReportFeed(client);
startProofFeed(client);
startAnticheatFeed(client);
startSuspectJoinFeed(client);
startMachineAttackFeed(client);
startAffiliateWithdrawals(client);
startAffiliatePayouts(client);

// Hyzen Clan, the guilds' own bot (src/clan): its own client and token, apart from this one.
const clanClient = await startClanBot(client);
// The staff's answer to a guild's request for that bot, in the private of who asked (works even without the clan bot).
startBotRequestReplies([clanClient, client]);

// Sem este listener, o Node derruba o processo inteiro sempre que o discord.js
// emite 'error' internamente (ex: erro assíncrono não tratado num handler de evento)
// — diferente de unhandledRejection, 'error' sem listener é fatal por padrão no Node.
client.on("error", (err) => {
  console.error("[client error]", err);
});

process.on("unhandledRejection", (err) => {
  console.error("[unhandledRejection]", err);
});

async function shutdown(signal) {
  console.log(`[index] ${signal} recebido, encerrando...`);
  client.destroy();
  clanClient?.destroy();
  await pool.end();
  process.exit(0);
}
process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
