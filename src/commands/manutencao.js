import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { getGuildConfig } from "../database/guildConfig.js";
import { getNetworkStatus, isBetaAccessOpen, setBetaAccessOpen, StatusTableMissingError } from "../database/networkStatus.js";
import { allowPlayer, disallowPlayer, findKnownPlayerName, listAllowedPlayers, MAX_NAME_LENGTH } from "../database/maintenanceAllowlist.js";
import { accessChangedText, accessLabel, BETA_TABLE_MISSING, buildBetaAccessEmbed } from "../utils/betaViews.js";
import { clearServerMaintenance, MAX_SERVER_REASON_LENGTH, SERVER_NAME_PATTERN, setServerMaintenance } from "../database/serverMaintenance.js";
import { buildView as buildServerMaintenanceView, offText, onText } from "../interactions/serverMaintenanceConfig.js";
import { badServerNameEmbed, TABLE_MISSING as SERVER_TABLE_MISSING } from "../utils/serverMaintenanceViews.js";
import { baseEmbed, errorEmbed, successEmbed } from "../utils/embeds.js";
import { isAdmin } from "../utils/permissions.js";

// Os jogadores que podem entrar no servidor durante a manutenção, além da equipe (quem tem
// hyzencore.maintenance.bypass): um testador, um criador de conteúdo. A mesma lista do /manutencao do jogo.
// /manutencao beta: os beta testers (quem tem a tag de beta no jogo) entram ou não — a mesma chave do /manutencao beta do jogo.
// /manutencao servidor e /manutencao servidores: um servidor só em manutenção (ex: o BedWars), sem fechar a rede inteira — o
// mesmo que /manutencao servidor no jogo e o /painel → Servidor do Jogo → Manutenção por Servidor.
export const data = new SlashCommandBuilder()
  .setName("manutencao")
  .setDescription("Manutenção: liberados, beta testers e manutenção de um servidor só (administradores).")
  .addSubcommand((sub) =>
    sub
      .setName("adicionar")
      .setDescription("Libera um jogador para entrar durante a manutenção.")
      .addStringOption((opt) => opt.setName("jogador").setDescription("O nome do jogador no Minecraft").setRequired(true).setMaxLength(MAX_NAME_LENGTH)),
  )
  .addSubcommand((sub) =>
    sub
      .setName("remover")
      .setDescription("Tira um jogador da lista (se ele estiver no servidor durante a manutenção, é desconectado).")
      .addStringOption((opt) => opt.setName("jogador").setDescription("O nome do jogador no Minecraft").setRequired(true).setMaxLength(MAX_NAME_LENGTH)),
  )
  .addSubcommand((sub) => sub.setName("lista").setDescription("Mostra quem está liberado para entrar durante a manutenção."))
  .addSubcommand((sub) =>
    sub
      .setName("beta")
      .setDescription("Libera ou bloqueia, na manutenção, quem tem a tag de beta no jogo.")
      .addStringOption((opt) =>
        opt
          .setName("estado")
          .setDescription("Liberar ou bloquear a entrada dos beta testers")
          .addChoices({ name: "🔓 Liberar", value: "liberar" }, { name: "🔒 Bloquear", value: "bloquear" }),
      ),
  )
  .addSubcommand((sub) =>
    sub
      .setName("servidor")
      .setDescription("Coloca um servidor só em manutenção, ou tira (quem estava nele vai para o lobby).")
      .addStringOption((opt) => opt.setName("nome").setDescription("O nome do servidor no proxy (lobby, bedwars...)").setRequired(true).setMaxLength(32))
      .addStringOption((opt) =>
        opt
          .setName("estado")
          .setDescription("Colocar ou tirar da manutenção")
          .setRequired(true)
          .addChoices({ name: "🛠️ Colocar em manutenção", value: "ligar" }, { name: "🟢 Tirar da manutenção", value: "desligar" }),
      )
      .addStringOption((opt) =>
        opt.setName("motivo").setDescription("Aparece para quem tenta entrar nele").setRequired(false).setMaxLength(MAX_SERVER_REASON_LENGTH),
      ),
  )
  .addSubcommand((sub) => sub.setName("servidores").setDescription("Mostra os servidores e quais estão em manutenção, para ligar ou desligar."));

export async function execute(interaction) {
  const cfg = getGuildConfig(interaction.guildId);
  if (!isAdmin(interaction.member, cfg)) {
    return interaction.reply({ embeds: [errorEmbed("Você não tem permissão para usar este comando.")], flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  try {
    const sub = interaction.options.getSubcommand();
    if (sub === "lista") return await showList(interaction, cfg);
    if (sub === "beta") return await betaAccess(interaction, cfg);
    if (sub === "servidores") return await interaction.editReply(await buildServerMaintenanceView(interaction, { panel: false }));
    if (sub === "servidor") return await serverMaintenance(interaction);

    const typed = interaction.options.getString("jogador", true).trim();
    if (!typed) return interaction.editReply({ embeds: [errorEmbed("Informe o nome do jogador.")] });

    if (sub === "adicionar") {
      // O nome como o jogador já entrou no servidor; um nome nunca visto também entra (pode ser a primeira vez dele),
      // mas com o aviso para conferir.
      const known = await findKnownPlayerName(typed);
      const name = known ?? typed;
      const added = await allowPlayer(name, interaction.user.tag.slice(0, 64));
      const note = known ? "" : "\n\n⚠️ Esse nome nunca entrou no servidor — confira se está escrito igual ao do Minecraft.";
      return interaction.editReply({
        embeds: [added ? successEmbed(`**${name}** pode entrar no servidor durante a manutenção.${note}`) : errorEmbed(`**${name}** já estava liberado.`)],
      });
    }

    const removed = await disallowPlayer(typed);
    return interaction.editReply({
      embeds: [removed ? successEmbed(`**${typed}** não pode mais entrar durante a manutenção.`) : errorEmbed(`**${typed}** não estava na lista.`)],
    });
  } catch (err) {
    if (err instanceof StatusTableMissingError) {
      const sub = interaction.options.getSubcommand();
      const missing =
        sub === "beta"
          ? BETA_TABLE_MISSING
          : sub === "servidor"
            ? SERVER_TABLE_MISSING
          : "O banco ainda não tem a lista da manutenção. Ela é criada pelo **HyzenCore** atualizado quando o servidor liga — atualize o plugin, ligue o servidor uma vez e tente de novo.";
      return interaction.editReply({ embeds: [errorEmbed(missing)] });
    }
    console.error("[manutencao] failed", err);
    return interaction.editReply({ embeds: [errorEmbed("Não consegui acessar a lista no banco de dados. Tente de novo em instantes.")] });
  }
}

async function serverMaintenance(interaction) {
  const name = interaction.options.getString("nome", true).trim();
  if (!SERVER_NAME_PATTERN.test(name)) return interaction.editReply({ embeds: [badServerNameEmbed()] });
  if (interaction.options.getString("estado", true) === "desligar") {
    const removed = await clearServerMaintenance(name);
    return interaction.editReply({ embeds: [removed ? successEmbed(offText(name)) : errorEmbed(`**${name}** não estava em manutenção.`)] });
  }
  const reason = interaction.options.getString("motivo")?.trim() || null;
  const inserted = await setServerMaintenance(name, reason, interaction.user.tag);
  return interaction.editReply({ embeds: [successEmbed(onText(name, reason, inserted))] });
}

// Sem estado: como está. Com: muda (e diz se já estava assim).
async function betaAccess(interaction, cfg) {
  const choice = interaction.options.getString("estado");
  const open = await isBetaAccessOpen();
  if (!choice) return interaction.editReply({ embeds: [buildBetaAccessEmbed(cfg, open)] });

  const wanted = choice === "liberar";
  if (wanted === open) {
    return interaction.editReply({ embeds: [errorEmbed(`A entrada dos beta testers já está ${accessLabel(open)}.`)] });
  }
  await setBetaAccessOpen(wanted);
  return interaction.editReply({ embeds: [successEmbed(accessChangedText(wanted, await getNetworkStatus()))] });
}

async function showList(interaction, cfg) {
  const players = await listAllowedPlayers();
  const embed = baseEmbed(cfg.communityName).setTitle(`🛠️ Liberados na manutenção (${players.length})`);
  if (!players.length) {
    embed.setDescription("Ninguém além da equipe. Use `/manutencao adicionar` para liberar um jogador.");
  } else {
    const lines = players.map((p) => `• **${p.name}** — por ${p.addedBy ?? "?"}${p.addedAt ? ` <t:${Math.floor(p.addedAt / 1000)}:R>` : ""}`);
    embed.setDescription(`${lines.join("\n")}`.slice(0, 4096));
  }
  embed.setFooter({ text: `${cfg.communityName} · a equipe (hyzencore.maintenance.bypass) entra sempre` });
  return interaction.editReply({ embeds: [embed] });
}
