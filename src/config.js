import dotenv from "dotenv";
import { keepHandAddedSettings } from "./utils/envLocal.js";

// .env is written again from the panel's variables on every reinstall (pterodactyl/egg-hyzenbot.json), so a setting
// that isn't one of them (CLAN_DISCORD_TOKEN) goes in .env.local, which the reinstall leaves alone. .env wins on a
// name that is in both. A setting added to .env by hand is copied to .env.local on start (keepHandAddedSettings).
const panelKeys = new Set(Object.keys(process.env));
dotenv.config();
dotenv.config({ path: ".env.local" });
keepHandAddedSettings(panelKeys);

const required = ["DISCORD_TOKEN", "DISCORD_CLIENT_ID"];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`[config] Variável de ambiente ausente: ${key}. Copie .env.example para .env e preencha os valores.`);
    process.exit(1);
  }
}

export const config = {
  token: process.env.DISCORD_TOKEN,
  clientId: process.env.DISCORD_CLIENT_ID,
  guildId: process.env.DISCORD_GUILD_ID || null,
  brandColor: 0x1f6f63,
  // The network's site (HyzenWeb): the report feed links each report to its page in the site's admin and to its proof.
  siteUrl: (process.env.SITE_URL || "https://hyzen.com.br").replace(/\/+$/, ""),
  mercadoPagoAccessToken: process.env.MERCADOPAGO_ACCESS_TOKEN || null,
  // Hyzen Clan (src/clan): the guilds' own bot, a second Discord app with its own token, which a guild's owner or a
  // leader adds to the guild's Discord server from its page on the site. Without the token it doesn't start.
  // memberLimit only shows in /guilda: the game's limit is HyzenGuild's config.yml member-limit.
  clan: {
    token: process.env.CLAN_DISCORD_TOKEN || null,
    memberLimit: Number(process.env.CLAN_GUILD_MEMBER_LIMIT || 50),
  },
  openaiApiKey: process.env.OPENAI_API_KEY || null,
  pg: {
    host: process.env.PGHOST || "localhost",
    port: Number(process.env.PGPORT || 5432),
    database: process.env.PGDATABASE || "hyzen_network",
    user: process.env.PGUSER || "hyzen",
    password: process.env.PGPASSWORD || "hyzen",
  },
  // Same Redis every HyzenCore instance writes cross-server presence to (see RedisManager#writePresence) —
  // used for /perfil's online/offline status. Not the same purpose as the JSON files in data/.
  redis: {
    host: process.env.REDISHOST || "localhost",
    port: Number(process.env.REDISPORT || 6379),
    password: process.env.REDISPASSWORD || undefined,
  },
};
