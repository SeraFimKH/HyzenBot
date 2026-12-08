import { SlashCommandBuilder, escapeMarkdown } from "discord.js";
import { errorEmbed } from "../../utils/embeds.js";
import { findGuildByDiscordServer, findGuildByNameOrTag, listGuildMembers } from "../../database/clanGuilds.js";
import { getOnlinePlayerIds } from "../../database/redis.js";
import { guildButtons, guildEmbed } from "../guildView.js";

// /guilda: the guild this Discord server belongs to (tied on the site), or any other by its name or tag.
export const data = new SlashCommandBuilder()
  .setName("guilda")
  .setDescription("Mostra a guilda deste servidor (ou outra pelo nome ou tag): nível, cargos e quem está online.")
  .addStringOption((opt) => opt.setName("nome").setDescription("Nome ou tag de outra guilda").setRequired(false).setMaxLength(32));

export async function execute(interaction) {
  await interaction.deferReply();

  const query = interaction.options.getString("nome")?.trim();
  const guild = query ? await findGuildByNameOrTag(query) : await findGuildByDiscordServer(interaction.guildId);
  if (!guild) {
    const message = query
      ? `Nenhuma guilda com o nome ou a tag **${escapeMarkdown(query)}**.`
      : "Este servidor ainda não é de nenhuma guilda. O dono ou um líder adiciona o bot pela página da guilda no site.";
    return interaction.editReply({ embeds: [errorEmbed(message)] });
  }

  const members = await listGuildMembers(guild.id);
  const online = await getOnlinePlayerIds(members.map((member) => member.player_id));
  return interaction.editReply({ embeds: [guildEmbed(guild, members, online)], components: [guildButtons(guild)] });
}
