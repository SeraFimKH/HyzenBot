import { MessageFlags } from "discord.js";
import { buildVoteInfoMessage } from "../utils/voteViews.js";

// The vote panel's "Recompensas e top do mês" button: the same as /votar, only for whoever clicked.
export async function handleInfo(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  await interaction.editReply(await buildVoteInfoMessage(interaction.user.id));
}
