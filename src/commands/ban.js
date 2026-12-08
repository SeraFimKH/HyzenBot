import { MessageFlags, SlashCommandBuilder } from "discord.js";
import { getGuildConfig } from "../database/guildConfig.js";
import { isStaff } from "../utils/permissions.js";
import { errorEmbed, successEmbed } from "../utils/embeds.js";
import { findActiveBan, insertPunishment, PunishmentType } from "../database/punishments.js";
import { resolveStaffId } from "../utils/staffContext.js";
import { parseDurationToMinutes } from "../utils/duration.js";
import { resolveTargetPlayer } from "../utils/playerResolver.js";
import { publishStaffAction } from "../database/redis.js";
import { discordTimestamp } from "../utils/format.js";
import { postStaffLog, punishmentLogEmbed, dmPunishedPlayer } from "../utils/staffLog.js";
import { punishmentNoticeEmbed, untilText } from "../utils/punishmentNotice.js";
import { PROOF_DEADLINE_HOURS, followPunishmentPosts, pendingProofField, proofPageUrl } from "../services/punishmentProofs.js";

export const data = new SlashCommandBuilder()
  .setName("ban")
  .setDescription("Bane um jogador (permanente, ou temporário com duração).")
  .addStringOption((opt) => opt.setName("motivo").setDescription("Motivo do banimento").setRequired(true).setMaxLength(255))
  .addStringOption((opt) => opt.setName("jogador").setDescription("Nome do jogador (IGN)").setRequired(false).setMaxLength(16))
  .addUserOption((opt) => opt.setName("membro").setDescription("Membro do Discord (precisa ter usado /verificar no jogo)").setRequired(false))
  .addStringOption((opt) =>
    opt.setName("duracao").setDescription("Duração (ex: 1d, 12h, 30m). Omita para banimento permanente.").setRequired(false),
  );

export async function execute(interaction) {
  const cfg = getGuildConfig(interaction.guildId);
  if (!isStaff(interaction.member, cfg)) {
    return interaction.reply({ embeds: [errorEmbed("Você não tem permissão para usar este comando.")], flags: MessageFlags.Ephemeral });
  }

  const motivo = interaction.options.getString("motivo", true).trim();
  const duracaoRaw = interaction.options.getString("duracao");

  let minutes = null;
  if (duracaoRaw) {
    minutes = parseDurationToMinutes(duracaoRaw);
    if (minutes === null) {
      return interaction.reply({
        embeds: [errorEmbed("Duração inválida. Use o formato `1d`, `12h`, `30m`, `1d12h`, etc.")],
        flags: MessageFlags.Ephemeral,
      });
    }
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const { player, error } = await resolveTargetPlayer(interaction);
  if (!player) {
    return interaction.editReply({ embeds: [errorEmbed(error)] });
  }

  const activeBan = await findActiveBan(player.id);
  if (activeBan) {
    return interaction.editReply({ embeds: [errorEmbed(`**${player.name}** já está banido (motivo: ${activeBan.reason}).`)] });
  }

  const staffId = await resolveStaffId(interaction.user.id);
  const punishment = await insertPunishment({
    playerId: player.id,
    type: minutes ? PunishmentType.TEMPBAN : PunishmentType.BAN,
    reason: motivo,
    staffId,
    expiresInMinutes: minutes,
  });
  await publishStaffAction({
    type: minutes ? PunishmentType.TEMPBAN : PunishmentType.BAN,
    playerId: player.id,
    reason: motivo,
    expiresAt: punishment.expires_at,
    staffTag: interaction.user.tag,
  });

  const duracaoTexto = untilText(punishment.expires_at);

  // Whoever bans posts the proof on the site within the deadline; the post shows it once it comes.
  const extraFields = punishment.expires_at ? [{ name: "Expira em", value: discordTimestamp(punishment.expires_at, "F"), inline: true }] : [];
  extraFields.push(pendingProofField(punishment));
  const logMessage = await postStaffLog(
    interaction.guild,
    "banLog",
    punishmentLogEmbed({
      title: "🔨 Banimento",
      color: 0xed4245,
      player,
      staffTag: interaction.user.tag,
      reason: motivo,
      extraFields,
    }),
  );
  followPunishmentPosts(punishment.id, [logMessage], interaction.user.id);

  await dmPunishedPlayer(
    interaction.client,
    player.id,
    punishmentNoticeEmbed({ type: punishment.type, staff: interaction.user.tag, reason: motivo, expiresAt: punishment.expires_at }),
  );

  return interaction.editReply({
    embeds: [
      successEmbed(
        `**${player.name}** foi banido ${duracaoTexto}.\n**Motivo:** ${motivo}\n\n` +
          `📎 Envie a prova no site em até ${PROOF_DEADLINE_HOURS} horas: [abrir a punição](${proofPageUrl(punishment.id)})`,
      ),
    ],
  });
}
