import { PermissionFlagsBits } from "discord.js";
import { baseEmbed } from "../utils/embeds.js";
import { findGuildByDiscordServer } from "../database/clanGuilds.js";
import { guildButtons, guildTitle } from "./guildView.js";

// When the bot joins a server: once the site has tied it to a guild (when Discord sends the person back, a few seconds
// after), a hello in the server's system channel saying whose server it is and what the bot does. A server nobody tied
// gets nothing; serverSweep leaves it.

const WAIT_MS = 20_000;
const NEEDED = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];

export async function welcome(guild) {
  await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  const clan = await findGuildByDiscordServer(guild.id);
  const channel = guild.systemChannel;
  if (!clan || !channel || !guild.members.me || !channel.permissionsFor(guild.members.me)?.has(NEEDED)) return;

  const embed = baseEmbed("Hyzen Clan")
    .setTitle("O Hyzen Clan chegou!")
    .setDescription(
      [
        `Este servidor agora é da guilda **${guildTitle(clan)}**.`,
        "",
        "**/stats**: as estatísticas de um jogador (ou as suas, depois de vincular a conta com /verificar no jogo).",
        "**/guilda**: a guilda, os cargos e quem está online agora.",
      ].join("\n"),
    );
  await channel.send({ embeds: [embed], components: [guildButtons(clan)] });
}
