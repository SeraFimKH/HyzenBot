import { linksMissingChannel, markReminded } from "../database/clanNotices.js";
import { NOTICE_PERMISSIONS, reminderEmbed } from "./noticeChannel.js";
import { sendDirect } from "./directMessage.js";

// A guild's Discord server needs a notice channel (/avisos): it's where the staff warns the guild when it breaks the
// server's rules. Until it has one, the owner (and whoever added the bot, if it was someone else) gets a private
// message saying so: the first GRACE_MINUTES after the bot came in, then once a day, MAX_REMINDERS times in all. When
// nobody can be reached in private, it goes to the server's system channel.

const TICK_MS = 10 * 60_000;
const MAX_REMINDERS = 3;
const HOURS_BETWEEN = 24;
const GRACE_MINUTES = 10;

export function startNoticeReminder(clanClient, mainClient) {
  const tick = () =>
    remind(clanClient, mainClient).catch((err) => console.error("[clan] Falha ao lembrar do canal de avisos:", err.message));
  setTimeout(tick, 60_000);
  setInterval(tick, TICK_MS);
}

async function remind(clanClient, mainClient) {
  if (!clanClient.isReady()) return;
  for (const link of await linksMissingChannel(MAX_REMINDERS, HOURS_BETWEEN, GRACE_MINUTES)) {
    const server = clanClient.guilds.cache.get(link.discord_guild_id);
    if (!server) continue;
    const payload = { embeds: [reminderEmbed(link, server.name, link.notice_reminders + 1, MAX_REMINDERS)] };

    let reached = false;
    for (const discordId of new Set([link.owner_discord_id, link.linker_discord_id].filter(Boolean))) {
      try {
        reached = (await sendDirect([clanClient, mainClient], discordId, payload)) || reached;
      } catch (err) {
        console.error(`[clan] Lembrete do canal de avisos para ${discordId}:`, err.message);
      }
    }
    if (!reached) reached = await postInSystemChannel(server, payload);
    await markReminded(link.guild_id);
    if (!reached) console.log(`[clan] Ninguém da guilda ${link.guild_id} recebeu o lembrete do canal de avisos.`);
  }
}

async function postInSystemChannel(server, payload) {
  const channel = server.systemChannel;
  if (!channel || !server.members.me || !channel.permissionsFor(server.members.me)?.has(NOTICE_PERMISSIONS)) return false;
  return channel.send(payload).then(
    () => true,
    () => false,
  );
}
