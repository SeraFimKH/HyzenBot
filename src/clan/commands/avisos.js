import { ChannelType, MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { baseEmbed, errorEmbed, successEmbed } from "../../utils/embeds.js";
import { findGuildByDiscordServer } from "../../database/clanGuilds.js";
import { setNoticeChannel } from "../../database/clanNotices.js";
import { guildTitle } from "../guildView.js";
import { NOTICE_PERMISSIONS } from "../noticeChannel.js";

// /avisos [canal]: picks the channel where the Hyzen staff's notices to the guild arrive (when it breaks the server's
// rules). Without a channel, the one it was used in. Only for who manages the Discord server.

const TEXT_CHANNELS = [ChannelType.GuildText, ChannelType.GuildAnnouncement];

export const data = new SlashCommandBuilder()
  .setName("avisos")
  .setDescription("Escolhe o canal onde a equipe do Hyzen avisa a guilda quando ela sai das regras do servidor.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption((opt) =>
    opt
      .setName("canal")
      .setDescription("O canal dos avisos (sem escolher: este canal)")
      .addChannelTypes(...TEXT_CHANNELS)
      .setRequired(false),
  );

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const clan = await findGuildByDiscordServer(interaction.guildId);
  if (!clan) {
    return interaction.editReply({
      embeds: [errorEmbed("Este servidor ainda não é de nenhuma guilda. O dono da guilda coloca o bot pela página da guilda no site.")],
    });
  }

  const channelId = interaction.options.getChannel("canal")?.id ?? interaction.channelId;
  const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !TEXT_CHANNELS.includes(channel.type)) {
    return interaction.editReply({ embeds: [errorEmbed("Escolha um canal de texto para os avisos.")] });
  }
  if (!channel.permissionsFor(interaction.guild.members.me)?.has(NOTICE_PERMISSIONS)) {
    return interaction.editReply({
      embeds: [errorEmbed(`Não consigo escrever em ${channel}. Libere para o Hyzen Clan: **Ver canal**, **Enviar mensagens** e **Inserir links**.`)],
    });
  }
  if (!(await setNoticeChannel(interaction.guildId, channel.id, channel.name))) {
    return interaction.editReply({ embeds: [errorEmbed("Não deu para salvar agora. Tente de novo daqui a pouco.")] });
  }

  const intro = baseEmbed("Hyzen Clan")
    .setTitle("Canal de avisos")
    .setDescription(
      `Os avisos da equipe do Hyzen para a guilda **${guildTitle(clan)}** chegam aqui. Eles vêm quando a guilda sai das regras do servidor, então vale deixar o canal visível para os membros.`,
    );
  await channel.send({ embeds: [intro] }).catch(() => {});
  console.log(`[clan] Guilda ${clan.id} escolheu o canal de avisos ${channel.id} em ${interaction.guildId}.`);
  return interaction.editReply({ embeds: [successEmbed(`Pronto: os avisos da equipe chegam em ${channel}.`)] });
}
