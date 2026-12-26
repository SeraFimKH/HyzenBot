import { Client, Events, GatewayIntentBits, REST, Routes } from "discord.js";
import { config } from "../config.js";
import { commandJson } from "../handlers/loadCommands.js";
import * as stats from "./commands/stats.js";
import * as skin from "./commands/skin.js";
import * as guilda from "./commands/guilda.js";
import * as avisos from "./commands/avisos.js";
import * as anuncios from "./commands/anuncios.js";
import { handleInteraction } from "./interactions.js";
import { startServerSweep } from "./serverSweep.js";
import { startNoticeDelivery } from "./noticeDelivery.js";
import { startAnnouncementDelivery } from "./announcementDelivery.js";
import { startNoticeReminder } from "./noticeReminder.js";
import { welcome } from "./welcome.js";

// Hyzen Clan: the guilds' bot. A second Discord app with its own token (CLAN_DISCORD_TOKEN), which a guild's owner (or
// its Leaders, when the owner allows) adds to the guild's own Discord server from the guild's page on the site, once the
// staff approved the guild's request (HyzenWeb GuildDiscordController, table hyzen_web_guild_discord; the answer reaches
// whoever asked through botRequestReplies). It has /stats, /skin, /guilda, /avisos (the channel for the staff's notices) and
// /anuncios (the channel for the staff's announcements to every guild), delivers both (noticeDelivery,
// announcementDelivery), reminds the owner while there's no notice channel (noticeReminder) and stays only in servers
// tied to a guild (serverSweep).
// It runs in this same process with its own client, apart from the Hyzen Network bot (mainClient, which also tries the
// private messages the clan bot can't send): without the token it doesn't start, and if it fails to log in the main bot
// carries on.

const COMMANDS = [stats, skin, guilda, avisos, anuncios];

export async function startClanBot(mainClient) {
  if (!config.clan.token) {
    console.log("[clan] CLAN_DISCORD_TOKEN não definido: o bot Hyzen Clan não vai ligar.");
    return null;
  }

  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  client.clanCommands = new Map(COMMANDS.map((command) => [command.data.name, command]));

  client.once(Events.ClientReady, async (ready) => {
    console.log(`[clan] Hyzen Clan online como ${ready.user.tag} em ${ready.guilds.cache.size} servidor(es).`);
    await registerCommands(ready).catch((err) => console.error("[clan] Falha ao registrar os comandos:", err.message));
    startServerSweep(ready);
    startNoticeDelivery(ready, mainClient);
    startAnnouncementDelivery(ready);
    startNoticeReminder(ready, mainClient);
  });
  client.on(Events.InteractionCreate, (interaction) => {
    handleInteraction(interaction).catch((err) => console.error("[clan] Falha numa interação:", err));
  });
  client.on(Events.GuildCreate, (guild) => {
    welcome(guild).catch((err) => console.error(`[clan] Falha ao dar oi em ${guild.id}:`, err.message));
  });
  client.on(Events.Error, (err) => console.error("[clan client error]", err));

  try {
    await client.login(config.clan.token);
  } catch (err) {
    console.error("[clan] Falha ao logar o Hyzen Clan. Confira CLAN_DISCORD_TOKEN no .env.", err.message);
    client.destroy();
    return null;
  }
  return client;
}

// Global commands (the bot is in many servers). Put on every start: Discord only changes what's different.
async function registerCommands(client) {
  const rest = new REST({ version: "10" }).setToken(config.clan.token);
  await rest.put(Routes.applicationCommands(client.application.id), { body: COMMANDS.map(commandJson) });
  console.log(`[clan] ${COMMANDS.length} comando(s) registrado(s).`);
}
