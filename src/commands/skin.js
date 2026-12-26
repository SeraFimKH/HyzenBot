import { AttachmentBuilder, SlashCommandBuilder } from "discord.js";
import { baseEmbed, errorEmbed } from "../utils/embeds.js";
import { resolveTargetPlayerOrSelf } from "../utils/playerResolver.js";
import { findSkin, skinImageUrl } from "../database/playerSkins.js";

// /skin: the player's skin as their game sent it. The body and head come drawn by the site; the skin file itself
// goes along as an attachment, so it can be downloaded and used.
export const data = new SlashCommandBuilder()
  .setName("skin")
  .setDescription("Mostra a skin de um jogador e manda o arquivo da skin. Sem alvo, mostra a sua.")
  .addStringOption((opt) => opt.setName("jogador").setDescription("Nome do jogador (IGN)").setRequired(false).setMaxLength(16))
  .addUserOption((opt) => opt.setName("membro").setDescription("Membro do Discord (precisa ter usado /verificar no jogo)").setRequired(false));

export async function execute(interaction) {
  await interaction.deferReply();

  const { player, error } = await resolveTargetPlayerOrSelf(interaction);
  if (!player) {
    return interaction.editReply({ embeds: [errorEmbed(error)] });
  }

  const name = player.display_name || player.name;
  const skin = await findSkin(player.id);
  if (!skin) {
    return interaction.editReply({
      embeds: [errorEmbed(`Ainda não temos a skin de **${name}**. Ela é salva quando o jogador entra no servidor.`)],
    });
  }

  const fileName = `${player.name.replace(/[^A-Za-z0-9_-]/g, "_") || "skin"}_skin.png`;
  const embed = baseEmbed()
    .setTitle(`Skin de ${name}`)
    .setDescription(`Modelo: **${skin.slim ? "fino (Alex)" : "clássico (Steve)"}**\nO arquivo da skin vai junto para baixar.`)
    .setImage(skinImageUrl(player.name, "body", skin.hash))
    .setThumbnail(skinImageUrl(player.name, "head", skin.hash));

  return interaction.editReply({
    embeds: [embed],
    files: [new AttachmentBuilder(skin.image, { name: fileName })],
  });
}
