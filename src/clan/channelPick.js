import { ChannelType } from "discord.js";
import { errorEmbed } from "../utils/embeds.js";
import { NOTICE_PERMISSIONS } from "./noticeChannel.js";

// The channel /avisos or /anuncios points at: the one picked in the "canal" option, or else the one the command was
// used in. It must be a text channel the Hyzen Clan bot can post embeds in.

export const TEXT_CHANNELS = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

// { channel } when it can be used, or { error } with the embed to answer.
export async function pickPostableChannel(interaction, what) {
  const channelId = interaction.options.getChannel("canal")?.id ?? interaction.channelId;
  const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !TEXT_CHANNELS.includes(channel.type)) {
    return { error: errorEmbed(`Escolha um canal de texto para ${what}.`) };
  }
  if (!channel.permissionsFor(interaction.guild.members.me)?.has(NOTICE_PERMISSIONS)) {
    return {
      error: errorEmbed(`Não consigo escrever em ${channel}. Libere para o Hyzen Clan: **Ver canal**, **Enviar mensagens** e **Inserir links**.`),
    };
  }
  return { channel };
}
