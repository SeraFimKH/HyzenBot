import { RESTJSONErrorCodes } from "discord.js";
import {
  clearAnnounceChannel,
  countAttempt,
  markDelivered,
  markFailed,
  pendingDeliveries,
} from "../database/clanAnnouncements.js";
import { clearNoticeChannel } from "../database/clanNotices.js";
import { announcementEmbed } from "./announcementView.js";

// Delivers the staff's announcements to every guild (written by the site's admin → Guildas → Anúncios, one copy per
// guild). Every TICK_MS: in the guild's announcement channel (/anuncios), or else in its notice channel (/avisos).
// Unlike notices, an announcement never goes to anyone's private messages: a guild with neither channel is marked
// failed, with the reason. A channel the bot can no longer post in is forgotten (the notice one makes noticeReminder ask
// the owner again). A Discord error that isn't about the channel is tried again, up to MAX_ATTEMPTS times.

const TICK_MS = 20_000;
const MAX_ATTEMPTS = 5;

// Where it went, as the site reads it (GuildAnnouncementDelivery::TO_ANNOUNCE_CHANNEL / TO_NOTICE_CHANNEL).
const TO_ANNOUNCE_CHANNEL = "anuncios";
const TO_NOTICE_CHANNEL = "avisos";

const CHANNEL_GONE = new Set([
  RESTJSONErrorCodes.UnknownChannel,
  RESTJSONErrorCodes.MissingAccess,
  RESTJSONErrorCodes.MissingPermissions,
]);

export function startAnnouncementDelivery(clanClient) {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await deliverPending(clanClient);
    } catch (err) {
      console.error("[clan] Falha ao entregar os anúncios das guildas:", err.message);
    } finally {
      busy = false;
    }
  };
  tick();
  setInterval(tick, TICK_MS);
}

async function deliverPending(client) {
  if (!client.isReady()) return;
  for (const delivery of await pendingDeliveries()) {
    try {
      const outcome = await deliver(client, delivery);
      if (outcome.to) {
        await markDelivered(delivery.id, outcome.to);
      } else {
        await markFailed(delivery.id, outcome.reason);
        console.log(`[clan] Anúncio para a guilda ${delivery.guild_id} não entregue: ${outcome.reason}.`);
      }
    } catch (err) {
      const attempts = await countAttempt(delivery.id);
      console.error(`[clan] Anúncio (entrega #${delivery.id}, tentativa ${attempts}):`, err.message);
      if (attempts >= MAX_ATTEMPTS) await markFailed(delivery.id, "o Discord recusou várias vezes");
    }
  }
}

async function deliver(client, delivery) {
  if (!delivery.discord_guild_id) return { reason: "a guilda tirou o bot do Discord" };

  if (delivery.announce_channel_id) {
    const payload = { embeds: [announcementEmbed(delivery)] };
    if (await postInChannel(client, delivery.announce_channel_id, delivery.discord_guild_id, payload)) {
      return { to: TO_ANNOUNCE_CHANNEL };
    }
    await clearAnnounceChannel(delivery.guild_id);
    console.log(`[clan] Canal de anúncios da guilda ${delivery.guild_id} sumiu ou ficou sem permissão: vai para o de avisos.`);
  }

  if (delivery.notice_channel_id) {
    const payload = { embeds: [announcementEmbed(delivery, { inNoticeChannel: true })] };
    if (await postInChannel(client, delivery.notice_channel_id, delivery.discord_guild_id, payload)) {
      return { to: TO_NOTICE_CHANNEL };
    }
    await clearNoticeChannel(delivery.guild_id);
    return { reason: "o bot não consegue mais escrever no canal de avisos da guilda" };
  }

  return {
    reason: delivery.announce_channel_id
      ? "o bot não consegue mais escrever no canal de anúncios da guilda e ela não tem canal de avisos"
      : "a guilda não escolheu canal de anúncios nem de avisos",
  };
}

// False when the channel is gone, isn't in the guild's server or the bot can't post there any more; other errors are
// thrown (tried again later).
async function postInChannel(client, channelId, discordGuildId, payload) {
  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel?.isTextBased() || channel.guildId !== discordGuildId) return false;
    await channel.send(payload);
    return true;
  } catch (err) {
    if (CHANNEL_GONE.has(err.code)) return false;
    throw err;
  }
}
