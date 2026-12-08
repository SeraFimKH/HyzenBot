import { RESTJSONErrorCodes } from "discord.js";
import {
  clearNoticeChannel,
  countAttempt,
  markDelivered,
  markFailed,
  pendingNotices,
} from "../database/clanNotices.js";
import { noticeEmbed } from "./noticeChannel.js";
import { sendDirect } from "./directMessage.js";

// Delivers the staff's notices to guilds (written by the site's admin → Guildas). Every TICK_MS: in the guild's notice
// channel (picked with /avisos), or else in the owner's private messages, by the Hyzen Clan bot or the Hyzen Network
// bot. A notice nobody can receive is marked failed, with the reason; the guild's members still read it on its page.
// A Discord error that isn't about the channel or the person is tried again, up to MAX_ATTEMPTS times.

const TICK_MS = 20_000;
const MAX_ATTEMPTS = 5;

// Where it went, as the site reads it (GuildNotice::TO_CHANNEL / TO_OWNER_DM).
const TO_CHANNEL = "canal";
const TO_OWNER_DM = "dm";

const CHANNEL_GONE = new Set([
  RESTJSONErrorCodes.UnknownChannel,
  RESTJSONErrorCodes.MissingAccess,
  RESTJSONErrorCodes.MissingPermissions,
]);

export function startNoticeDelivery(clanClient, mainClient) {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await deliverPending(clanClient, mainClient);
    } catch (err) {
      console.error("[clan] Falha ao entregar os avisos das guildas:", err.message);
    } finally {
      busy = false;
    }
  };
  tick();
  setInterval(tick, TICK_MS);
}

async function deliverPending(clanClient, mainClient) {
  if (!clanClient.isReady()) return;
  for (const notice of await pendingNotices()) {
    try {
      const outcome = await deliver(notice, clanClient, mainClient);
      if (outcome.to) {
        await markDelivered(notice.id, outcome.to);
      } else {
        await markFailed(notice.id, outcome.reason);
        console.log(`[clan] Aviso #${notice.id} para a guilda ${notice.guild_id} não entregue: ${outcome.reason}.`);
      }
    } catch (err) {
      const attempts = await countAttempt(notice.id);
      console.error(`[clan] Aviso #${notice.id} (tentativa ${attempts}):`, err.message);
      if (attempts >= MAX_ATTEMPTS) await markFailed(notice.id, "o Discord recusou várias vezes, tente mandar de novo");
    }
  }
}

async function deliver(notice, clanClient, mainClient) {
  if (notice.notice_channel_id) {
    if (await postInChannel(clanClient, notice)) return { to: TO_CHANNEL };
    await clearNoticeChannel(notice.guild_id);
    console.log(`[clan] Canal de avisos da guilda ${notice.guild_id} sumiu ou ficou sem permissão: vai para o privado do dono.`);
  }
  if (!notice.owner_discord_id) {
    return { reason: "a guilda não tem canal de avisos e o dono não vinculou o Discord" };
  }
  const embed = noticeEmbed(notice, notice.message, { inPrivate: true, hasBot: Boolean(notice.discord_guild_id) });
  if (await sendDirect([clanClient, mainClient], notice.owner_discord_id, { embeds: [embed] })) return { to: TO_OWNER_DM };
  return { reason: "a guilda não tem canal de avisos e o dono não recebe mensagens privadas dos bots" };
}

// False when the channel is gone or the bot can't post there any more; other errors are thrown (tried again later).
async function postInChannel(client, notice) {
  try {
    const channel = await client.channels.fetch(notice.notice_channel_id);
    if (!channel?.isTextBased() || channel.guildId !== notice.discord_guild_id) return false;
    await channel.send({ embeds: [noticeEmbed(notice, notice.message)] });
    return true;
  } catch (err) {
    if (CHANNEL_GONE.has(err.code)) return false;
    throw err;
  }
}
