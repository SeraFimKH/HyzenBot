import { baseEmbed } from "../utils/embeds.js";
import { findGuildByDiscordServer } from "../database/clanGuilds.js";
import { guildButtons, guildTitle } from "./guildView.js";
import { NOTICE_PERMISSIONS } from "./noticeChannel.js";

// When the bot joins a server: once the site has tied it to a guild (when Discord sends the person back, a few seconds
// after), a hello in the server's system channel saying whose server it is, what the bot does and that the guild needs a
// notice channel (/avisos) for the staff's notices, and where the announcements to every guild go (/anuncios);
// noticeReminder keeps asking the owner until it has a notice channel. A server
// nobody tied gets nothing; serverSweep leaves it.

const WAIT_MS = 20_000;

export async function welcome(guild) {
  await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
  const clan = await findGuildByDiscordServer(guild.id);
  const channel = guild.systemChannel;
  if (!clan || !channel || !guild.members.me || !channel.permissionsFor(guild.members.me)?.has(NOTICE_PERMISSIONS)) return;

  const embed = baseEmbed("Hyzen Clan")
    .setTitle("O Hyzen Clan chegou!")
    .setDescription(
      [
        `Este servidor agora é da guilda **${guildTitle(clan)}**.`,
        "",
        "**/stats**: as estatísticas de um jogador (ou as suas, depois de vincular a conta com /verificar no jogo).",
        "**/skin**: a skin de um jogador, com o arquivo para baixar.",
        "**/guilda**: a guilda, os cargos e quem está online agora.",
        "",
        "**Importante: escolha o canal de avisos com /avisos.** Se a guilda sair das regras do servidor, a equipe do Hyzen avisa por ele. Enquanto não tiver, o aviso vai no privado do dono.",
        "**/anuncios**: o canal dos anúncios do Hyzen para as guildas (novidades, eventos, atualizações). Sem ele, os anúncios chegam no canal de avisos.",
      ].join("\n"),
    );
  await channel.send({ embeds: [embed], components: [guildButtons(clan)] });
}
