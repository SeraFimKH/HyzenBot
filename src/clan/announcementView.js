import { baseEmbed } from "../utils/embeds.js";

// How the staff's announcements to every guild look in Discord, and the hello posted when a guild picks the channel.

const ANNOUNCE_COLOR = 0x8b5cf6;
const DEFAULT_TITLE = "Anúncio do Hyzen";

// announcement: { title, message }. inNoticeChannel: the guild has no announcement channel, so it went to the notice one.
export function announcementEmbed(announcement, { inNoticeChannel = false } = {}) {
  const lines = [announcement.message];
  if (inNoticeChannel) {
    lines.push("", "-# Para receber os anúncios do Hyzen em outro canal, use **/anuncios**.");
  }
  return baseEmbed("Hyzen Clan")
    .setColor(ANNOUNCE_COLOR)
    .setTitle((announcement.title || DEFAULT_TITLE).slice(0, 256))
    .setDescription(lines.join("\n").slice(0, 4096));
}

export function announceChannelIntro(guildName) {
  return baseEmbed("Hyzen Clan")
    .setColor(ANNOUNCE_COLOR)
    .setTitle("Canal de anúncios")
    .setDescription(
      `A guilda **${guildName}** recebe aqui os anúncios do Hyzen para as guildas: novidades, eventos e atualizações.`,
    );
}
