import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";
import { buildVotePanelMessage } from "../utils/voteViews.js";

// Posts the fixed vote panel (the "Votar no Hyzen" button, and one that shows the rewards and the month's top to
// whoever clicks it) in this channel. Separate from /painel, like /painel-verificacao.
export const data = new SlashCommandBuilder()
  .setName("painel-votos")
  .setDescription("Posta o painel fixo com o botão de votar no servidor neste canal.")
  .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

export async function execute(interaction) {
  await interaction.channel.send(await buildVotePanelMessage());
  await interaction.reply({ content: "Painel de votos postado.", flags: MessageFlags.Ephemeral });
}
