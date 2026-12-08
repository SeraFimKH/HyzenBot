import { PermissionFlagsBits } from "discord.js";
import { baseEmbed } from "../utils/embeds.js";
import { guildTitle } from "./guildView.js";

// What the notice channel is about: the permissions the bot needs there, the staff's notice as it is posted, and the
// reminder sent to an owner whose guild hasn't picked a channel yet.

export const NOTICE_PERMISSIONS = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks];

const WARN_COLOR = 0xfbbf24;

// guild: { name, tag }. inPrivate: sent to the owner because the guild has no channel (hasBot: whether it has the bot).
export function noticeEmbed(guild, message, { inPrivate = false, hasBot = true } = {}) {
  const lines = [message];
  if (inPrivate) {
    lines.push(
      "",
      hasBot
        ? "-# Chegou no seu privado porque a guilda ainda não tem canal de avisos. Escolha um com **/avisos** no Discord da guilda."
        : "-# Chegou no seu privado porque a guilda não tem o bot Hyzen Clan no Discord. Dá para colocar pela página da guilda no site.",
    );
  }
  return baseEmbed("Hyzen Clan")
    .setColor(WARN_COLOR)
    .setTitle(`Aviso da equipe do Hyzen para a guilda ${guildTitle(guild)}`)
    .setDescription(lines.join("\n").slice(0, 4096));
}

export function reminderEmbed(guild, serverName, number, total) {
  return baseEmbed("Hyzen Clan")
    .setColor(WARN_COLOR)
    .setTitle("Falta o canal de avisos")
    .setDescription(
      [
        `O servidor **${serverName}** é da guilda **${guildTitle(guild)}**, mas ainda não tem um canal de avisos.`,
        "",
        "Se a guilda sair das regras do Hyzen, é por esse canal que a equipe avisa. Para escolher, use **/avisos** no servidor da guilda (no próprio canal, ou indicando qual).",
        "",
        `-# Lembrete ${number} de ${total}. Enquanto não tiver canal, os avisos chegam no privado do dono.`,
      ].join("\n"),
    );
}
