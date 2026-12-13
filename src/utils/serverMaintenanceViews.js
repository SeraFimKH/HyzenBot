import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle } from "discord.js";
import { MAX_SERVER_REASON_LENGTH } from "../database/serverMaintenance.js";
import { baseEmbed, errorEmbed } from "./embeds.js";

export const SELECT_ID = "srvmaint_select";
export const OTHER_BUTTON_ID = "srvmaint_other";
export const ON_MODAL_PREFIX = "srvmaint_on:";
export const OTHER_MODAL_ID = "srvmaint_other_modal";
export const TABLE_MISSING =
  "O banco ainda não tem a tabela da manutenção por servidor. Ela é criada pelo **HyzenCore** atualizado quando um servidor liga — atualize o plugin, ligue o servidor uma vez e tente de novo.";
// Discord takes at most 25 options in a select menu.
const MAX_OPTIONS = 25;

function serverLine(server) {
  if (server.maintenance) {
    const { reason, changedBy, changedAt } = server.maintenance;
    const when = changedAt ? ` <t:${Math.floor(changedAt / 1000)}:R>` : "";
    return `🛠️ **${server.name}** — em manutenção, por ${changedBy ?? "?"}${when}${reason ? `\n　Motivo: ${reason}` : ""}`;
  }
  if (!server.running) return `⚫ **${server.name}** — desligado`;
  return `🟢 **${server.name}** — aberto · ${server.players} jogador${server.players === 1 ? "" : "es"}`;
}

export function buildServerMaintenanceEmbed(cfg, overview) {
  const lines = overview.servers.map(serverLine);
  const notes = [];
  if (overview.networkClosed) notes.push("⚠️ A **rede inteira** está em manutenção agora (Definir Status do Servidor): todos os servidores estão fechados.");
  if (!overview.redisOk) notes.push("⚠️ Não consegui ver quais servidores estão ligados agora — aparecem só os que estão em manutenção.");
  return baseEmbed(cfg.communityName)
    .setTitle("🛠️ Manutenção por servidor")
    .setDescription(
      [
        "Escolha um servidor na lista para colocar ou tirar da manutenção. Em manutenção, só entram nele a equipe, os liberados (`/manutencao lista`) e os beta testers liberados; quem estava nele vai para o lobby.",
        ...notes,
        "",
        lines.length ? lines.join("\n") : "Nenhum servidor ligado agora. Use **Outro servidor** para digitar o nome.",
      ]
        .join("\n")
        .slice(0, 4096),
    );
}

// The overview, a select with every server and the "Outro servidor" button; extra goes after it (the panel's back
// button). notice: an embed shown above, the result of the last change.
export function buildServerMaintenanceView(cfg, overview, { notice = null, extraButtons = [] } = {}) {
  const components = [];
  const options = overview.servers.slice(0, MAX_OPTIONS).map((server) => ({
    label: server.name,
    value: server.name,
    emoji: server.maintenance ? "🛠️" : server.running ? "🟢" : "⚫",
    description: server.maintenance ? "Em manutenção — escolha para abrir de novo" : "Aberto — escolha para colocar em manutenção",
  }));
  if (options.length) {
    components.push(
      new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(SELECT_ID).setPlaceholder("Escolha um servidor...").addOptions(options)),
    );
  }
  components.push(
    new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(OTHER_BUTTON_ID).setLabel("✏️ Outro servidor (digitar o nome)").setStyle(ButtonStyle.Secondary),
      ...extraButtons,
    ),
  );
  const embeds = notice ? [notice, buildServerMaintenanceEmbed(cfg, overview)] : [buildServerMaintenanceEmbed(cfg, overview)];
  return { embeds, components };
}

function reasonInput() {
  return new TextInputBuilder()
    .setCustomId("motivo")
    .setLabel("Motivo (opcional, aparece para os jogadores)")
    .setStyle(TextInputStyle.Short)
    .setPlaceholder("Ex: Mapa novo, voltamos às 18h")
    .setMaxLength(MAX_SERVER_REASON_LENGTH)
    .setRequired(false);
}

export function buildMaintenanceOnModal(serverName) {
  return new ModalBuilder()
    .setCustomId(`${ON_MODAL_PREFIX}${serverName}`)
    .setTitle(`Manutenção: ${serverName}`.slice(0, 45))
    .addComponents(new ActionRowBuilder().addComponents(reasonInput()));
}

export function buildOtherServerModal() {
  const name = new TextInputBuilder()
    .setCustomId("servidor")
    .setLabel("Nome do servidor (lobby, bedwars...)")
    .setStyle(TextInputStyle.Short)
    .setMaxLength(32)
    .setRequired(true);
  return new ModalBuilder()
    .setCustomId(OTHER_MODAL_ID)
    .setTitle("Colocar um servidor em manutenção")
    .addComponents(new ActionRowBuilder().addComponents(name), new ActionRowBuilder().addComponents(reasonInput()));
}

export function badServerNameEmbed() {
  return errorEmbed("Nome de servidor inválido: use letras, números, `-` e `_` (até 32), como na lista do proxy.");
}
