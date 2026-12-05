import { MessageFlags } from "discord.js";
import { getGuildConfig } from "../database/guildConfig.js";
import { findPlayerById } from "../database/players.js";
import { errorEmbed } from "../utils/embeds.js";
import { isStaff } from "../utils/permissions.js";
import { playerInfoReply } from "../utils/playerInfo.js";
import { PAGE_SELECT_PREFIX, REFRESH_PREFIX } from "../utils/playerInfoViews.js";

// The menu and the "Atualizar" button under /infoplayer: the same message, another page (or the same one read again).
// The reply is only ever seen by whoever ran the command, but the staff check runs again: roles can change meanwhile.

export async function handlePageSelect(interaction) {
  const playerId = interaction.customId.slice(PAGE_SELECT_PREFIX.length);
  return show(interaction, playerId, interaction.values[0]);
}

export async function handleRefresh(interaction) {
  const [page, playerId] = interaction.customId.slice(REFRESH_PREFIX.length).split(":");
  return show(interaction, playerId, page);
}

async function show(interaction, playerId, page) {
  if (!interaction.inCachedGuild() || !isStaff(interaction.member, getGuildConfig(interaction.guildId))) {
    return interaction.reply({ embeds: [errorEmbed("Você não tem permissão para ver isto.")], flags: MessageFlags.Ephemeral });
  }
  await interaction.deferUpdate();
  const player = /^\d+$/.test(playerId) ? await findPlayerById(playerId) : null;
  if (!player) {
    return interaction.editReply({ embeds: [errorEmbed("Esse jogador não existe mais (a conta pode ter sido apagada ou transferida).")], components: [] });
  }
  return interaction.editReply(await playerInfoReply(player, page));
}
