import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { errorEmbed, successEmbed } from "../../utils/embeds.js";
import { findGuildByDiscordServer } from "../../database/clanGuilds.js";
import { setAnnounceChannel } from "../../database/clanAnnouncements.js";
import { guildTitle } from "../guildView.js";
import { TEXT_CHANNELS, pickPostableChannel } from "../channelPick.js";
import { announceChannelIntro } from "../announcementView.js";

// /anuncios [canal]: picks the channel where the Hyzen staff's announcements to every guild arrive (news, events,
// updates). Without a channel, the one it was used in. Until a guild picks one, announcements go to its notice channel
// (/avisos). Only for who manages the Discord server.

export const data = new SlashCommandBuilder()
  .setName("anuncios")
  .setDescription("Escolhe o canal dos anúncios do Hyzen para as guildas: novidades, eventos e atualizações.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
  .addChannelOption((opt) =>
    opt
      .setName("canal")
      .setDescription("O canal dos anúncios (sem escolher: este canal)")
      .addChannelTypes(...TEXT_CHANNELS)
      .setRequired(false),
  );

export async function execute(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const clan = await findGuildByDiscordServer(interaction.guildId);
  if (!clan) {
    return interaction.editReply({
      embeds: [errorEmbed("Este servidor ainda não é de nenhuma guilda. O dono da guilda pede o bot pela página da guilda no site.")],
    });
  }

  const { channel, error } = await pickPostableChannel(interaction, "os anúncios");
  if (error) return interaction.editReply({ embeds: [error] });
  if (!(await setAnnounceChannel(interaction.guildId, channel.id, channel.name))) {
    return interaction.editReply({ embeds: [errorEmbed("Não deu para salvar agora. Tente de novo daqui a pouco.")] });
  }

  await channel.send({ embeds: [announceChannelIntro(guildTitle(clan))] }).catch(() => {});
  console.log(`[clan] Guilda ${clan.id} escolheu o canal de anúncios ${channel.id} em ${interaction.guildId}.`);
  return interaction.editReply({ embeds: [successEmbed(`Pronto: os anúncios do Hyzen chegam em ${channel}.`)] });
}
