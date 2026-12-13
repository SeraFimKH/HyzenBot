import { ButtonBuilder, ButtonStyle, MessageFlags } from "discord.js";
import { getGuildConfig } from "../database/guildConfig.js";
import { StatusTableMissingError } from "../database/networkStatus.js";
import { clearServerMaintenance, SERVER_NAME_PATTERN, setServerMaintenance } from "../database/serverMaintenance.js";
import { getServerMaintenanceOverview } from "../services/serverMaintenance.js";
import { errorEmbed, successEmbed } from "../utils/embeds.js";
import { isAdmin } from "../utils/permissions.js";
import {
  badServerNameEmbed,
  buildMaintenanceOnModal,
  buildOtherServerModal,
  buildServerMaintenanceView,
  ON_MODAL_PREFIX,
  TABLE_MISSING,
} from "../utils/serverMaintenanceViews.js";

// /painel → Servidor do Jogo → Manutenção por Servidor, and /manutencao servidores: the servers with their state; one
// chosen from the list goes into maintenance (with a reason, in a modal) or out of it; "Outro servidor" types a name.
export const MENU_VALUE = "manutencao_servidores";
const BACK_ID = "painel_back";

function backButton() {
  return new ButtonBuilder().setCustomId(BACK_ID).setLabel("⬅️ Voltar ao painel").setStyle(ButtonStyle.Secondary);
}

// The view opened from the panel keeps its back button; the one from /manutencao servidores has none.
function fromPanel(interaction) {
  return Boolean(interaction.message?.components?.some((row) => row.components?.some((component) => component.customId === BACK_ID)));
}

function failure(err) {
  if (err instanceof StatusTableMissingError) return errorEmbed(TABLE_MISSING);
  console.error("[serverMaintenance] failed", err);
  return errorEmbed("Não consegui acessar o banco de dados. Tente de novo em instantes.");
}

export async function buildView(interaction, { notice = null, panel = true } = {}) {
  const cfg = getGuildConfig(interaction.guildId);
  try {
    const overview = await getServerMaintenanceOverview();
    return buildServerMaintenanceView(cfg, overview, { notice, extraButtons: panel ? [backButton()] : [] });
  } catch (err) {
    return { embeds: [failure(err)], components: [] };
  }
}

export async function handleMenu(interaction) {
  await interaction.deferUpdate();
  return interaction.editReply(await buildView(interaction));
}

async function refuseIfNotAdmin(interaction) {
  if (isAdmin(interaction.member, getGuildConfig(interaction.guildId))) return false;
  await interaction.reply({ embeds: [errorEmbed("Você não tem permissão para fazer isso.")], flags: MessageFlags.Ephemeral });
  return true;
}

export function onText(name, reason, inserted) {
  return inserted
    ? `**${name}** está em manutenção: quem não é da equipe foi levado ao lobby.${reason ? ` Motivo: ${reason}` : ""}`
    : `**${name}** já estava em manutenção — o motivo foi atualizado.`;
}

export function offText(name) {
  return `**${name}** saiu da manutenção e está aberto de novo.`;
}

// A server in maintenance comes out right away; one open asks for the reason first.
export async function handleSelect(interaction) {
  if (await refuseIfNotAdmin(interaction)) return;
  const name = interaction.values[0];
  const panel = fromPanel(interaction);
  let overview;
  try {
    overview = await getServerMaintenanceOverview();
  } catch (err) {
    return interaction.update({ embeds: [failure(err)], components: [] });
  }
  const server = overview.servers.find((candidate) => candidate.key === name.toLowerCase());
  if (!server?.maintenance) return interaction.showModal(buildMaintenanceOnModal(name));

  await interaction.deferUpdate();
  let notice;
  try {
    const removed = await clearServerMaintenance(name);
    notice = removed ? successEmbed(offText(server.name)) : errorEmbed(`**${server.name}** não estava em manutenção.`);
  } catch (err) {
    notice = failure(err);
  }
  return interaction.editReply(await buildView(interaction, { notice, panel }));
}

export async function handleOtherButton(interaction) {
  if (await refuseIfNotAdmin(interaction)) return;
  return interaction.showModal(buildOtherServerModal());
}

export async function handleOnModal(interaction) {
  return putInMaintenance(interaction, interaction.customId.slice(ON_MODAL_PREFIX.length));
}

export async function handleOtherModal(interaction) {
  return putInMaintenance(interaction, interaction.fields.getTextInputValue("servidor").trim());
}

async function putInMaintenance(interaction, name) {
  if (await refuseIfNotAdmin(interaction)) return;
  const panel = fromPanel(interaction);
  if (interaction.isFromMessage()) {
    await interaction.deferUpdate();
  } else {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  }
  if (!SERVER_NAME_PATTERN.test(name)) {
    return interaction.editReply(await buildView(interaction, { notice: badServerNameEmbed(), panel }));
  }
  const reason = interaction.fields.getTextInputValue("motivo")?.trim() || null;
  let notice;
  try {
    const inserted = await setServerMaintenance(name, reason, interaction.user.tag);
    notice = successEmbed(onText(name, reason, inserted));
  } catch (err) {
    notice = failure(err);
  }
  return interaction.editReply(await buildView(interaction, { notice, panel }));
}
