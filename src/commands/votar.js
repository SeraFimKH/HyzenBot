import { SlashCommandBuilder } from "discord.js";
import { buildVoteInfoMessage } from "../utils/voteViews.js";

// /votar: the vote link as a button, what a vote gives and this month's top voters (the same list as the game).
export const data = new SlashCommandBuilder()
  .setName("votar")
  .setDescription("Mostra o link para votar no servidor, as recompensas e quem mais votou no mês.");

export async function execute(interaction) {
  await interaction.deferReply();
  await interaction.editReply(await buildVoteInfoMessage(interaction.user.id));
}
