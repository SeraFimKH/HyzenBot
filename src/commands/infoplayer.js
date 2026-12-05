import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { getGuildConfig } from "../database/guildConfig.js";
import { isStaff } from "../utils/permissions.js";
import { errorEmbed } from "../utils/embeds.js";
import { resolveTargetPlayer } from "../utils/playerResolver.js";
import { playerInfoReply } from "../utils/playerInfo.js";
import { DEFAULT_PAGE, PAGES } from "../utils/playerInfoViews.js";

// [Staff] The player's whole record, a page at a time (summary, connections, linked accounts, punishments, stats,
// economy, social): the same things the site's admin and the in-game record show. Only whoever runs it sees the reply.
export const data = new SlashCommandBuilder()
  .setName("infoplayer")
  .setDescription("[Staff] Ficha completa do jogador: conta, conexões, contas ligadas, punições, stats e loja.")
  .addStringOption((opt) => opt.setName("jogador").setDescription("Nome do jogador (IGN)").setRequired(false).setMaxLength(16))
  .addUserOption((opt) => opt.setName("membro").setDescription("Membro do Discord (precisa ter usado /verificar no jogo)").setRequired(false))
  .addStringOption((opt) =>
    opt
      .setName("pagina")
      .setDescription("Abrir direto numa página (padrão: Resumo)")
      .setRequired(false)
      .addChoices(...PAGES.map((page) => ({ name: page.label, value: page.value }))),
  );

export async function execute(interaction) {
  const cfg = getGuildConfig(interaction.guildId);
  if (!isStaff(interaction.member, cfg)) {
    return interaction.reply({ embeds: [errorEmbed("Você não tem permissão para usar este comando.")], flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const { player, error } = await resolveTargetPlayer(interaction);
  if (!player) {
    return interaction.editReply({ embeds: [errorEmbed(error)] });
  }

  return interaction.editReply(await playerInfoReply(player, interaction.options.getString("pagina") ?? DEFAULT_PAGE));
}
