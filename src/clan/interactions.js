import { MessageFlags } from "discord.js";
import { errorEmbed } from "../utils/embeds.js";

// The Hyzen Clan bot's slash commands (client.clanCommands). It has no buttons or menus of its own: its only button is
// a link to the site.
export async function handleInteraction(interaction) {
  if (!interaction.isChatInputCommand()) return;
  const command = interaction.client.clanCommands.get(interaction.commandName);
  if (!command) return;
  if (!interaction.inGuild()) {
    return replyError(interaction, "Use os comandos do Hyzen Clan dentro do servidor da guilda.");
  }
  try {
    await command.execute(interaction);
  } catch (err) {
    console.error(`[clan] /${interaction.commandName} falhou:`, err);
    await replyError(interaction, "Algo deu errado. Tente de novo daqui a pouco.");
  }
}

async function replyError(interaction, message) {
  const payload = { embeds: [errorEmbed(message)], flags: MessageFlags.Ephemeral };
  if (interaction.deferred || interaction.replied) {
    await interaction.editReply({ embeds: payload.embeds }).catch(() => {});
  } else {
    await interaction.reply(payload).catch(() => {});
  }
}
