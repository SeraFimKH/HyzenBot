import { MessageFlags, PermissionsBitField, RESTJSONErrorCodes, SlashCommandBuilder } from "discord.js";
import { getGuildConfig } from "../database/guildConfig.js";
import { setPoll, getPoll, updatePoll, findLatestOpenPoll, isPollClosed } from "../database/polls.js";
import { isAdmin } from "../utils/permissions.js";
import { errorEmbed, successEmbed } from "../utils/embeds.js";
import { buildPollEmbed, buildPollButtons } from "../utils/pollEmbed.js";
import { buildAnnouncePing } from "../utils/announcePing.js";
import { formatPermissionList, missingPermissions } from "../utils/channelPermissions.js";
import {
  ANSWER_INPUT_MAX_LENGTH,
  DEFAULT_DURATION_HOURS,
  DURATION_CHOICES,
  LONG_TEXT_QUESTION,
  MAX_ANSWERS,
  QUESTION_INPUT_MAX_LENGTH,
  QUESTION_MAX_LENGTH,
  answerProblem,
  buildDiscordPoll,
  durationLabel,
  parseAnswer,
  splitQuestion,
} from "../utils/discordPoll.js";

// /enquete criar publica uma enquete do Discord (barras, porcentagem e "Votação encerrada" do próprio Discord).
// /enquete encerrar fecha antes do prazo — e também as enquetes antigas, de botões, que ainda estiverem abertas.

const { Flags } = PermissionsBitField;
const PRIZE_MAX_LENGTH = 500;
const MESSAGE_GONE = new Set([RESTJSONErrorCodes.UnknownMessage, RESTJSONErrorCodes.UnknownChannel]);

function buildCreateSubcommand(sub) {
  sub
    .setName("criar")
    .setDescription("Publica uma enquete do Discord neste canal, com até 10 opções.")
    .addStringOption((opt) =>
      opt
        .setName("pergunta")
        .setDescription(`Pergunta da enquete (passando de ${QUESTION_MAX_LENGTH} letras, o texto vai em cima da enquete)`)
        .setRequired(true)
        .setMaxLength(QUESTION_INPUT_MAX_LENGTH),
    );
  for (let n = 1; n <= MAX_ANSWERS; n++) {
    const description = n === 1 ? "Opção 1 (pode começar com um emoji, ex.: ✅ Gostei da ideia)" : `Opção ${n}`;
    sub.addStringOption((opt) =>
      opt.setName(`opcao${n}`).setDescription(description).setRequired(n <= 2).setMaxLength(ANSWER_INPUT_MAX_LENGTH),
    );
  }
  return sub
    .addIntegerOption((opt) =>
      opt.setName("duracao").setDescription("Quanto tempo fica aberta (padrão: 1 dia)").setRequired(false).addChoices(...DURATION_CHOICES),
    )
    .addBooleanOption((opt) =>
      opt.setName("varias_respostas").setDescription("Deixar marcar mais de uma opção (padrão: não)").setRequired(false),
    )
    .addStringOption((opt) =>
      opt.setName("premio").setDescription("Prêmio para quem participar (opcional)").setRequired(false).setMaxLength(PRIZE_MAX_LENGTH),
    );
}

export const data = new SlashCommandBuilder()
  .setName("enquete")
  .setDescription("Cria e gerencia enquetes para a comunidade (apenas administradores).")
  .addSubcommand(buildCreateSubcommand)
  .addSubcommand((sub) =>
    sub
      .setName("encerrar")
      .setDescription("Encerra uma enquete antes do prazo.")
      .addStringOption((opt) =>
        opt.setName("mensagem_id").setDescription("ID da mensagem da enquete (padrão: a mais recente aberta)").setRequired(false),
      ),
  );

export async function execute(interaction) {
  const cfg = getGuildConfig(interaction.guildId);

  if (!isAdmin(interaction.member, cfg)) {
    return interaction.reply({ embeds: [errorEmbed("Você não tem permissão para usar este comando.")], flags: MessageFlags.Ephemeral });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const sub = interaction.options.getSubcommand();
  if (sub === "criar") return createPoll(interaction, cfg);
  if (sub === "encerrar") return closePoll(interaction);
}

async function createPoll(interaction, cfg) {
  const text = interaction.options.getString("pergunta", true).trim();
  const answers = [];
  for (let n = 1; n <= MAX_ANSWERS; n++) {
    const raw = interaction.options.getString(`opcao${n}`)?.trim();
    if (!raw) continue;
    const answer = parseAnswer(raw);
    const problem = answerProblem(answer, n);
    if (problem) return interaction.editReply({ embeds: [errorEmbed(problem)] });
    answers.push(answer);
  }
  if (!text || answers.length < 2) {
    return interaction.editReply({ embeds: [errorEmbed("A enquete precisa de uma pergunta e de pelo menos 2 opções.")] });
  }
  const hours = interaction.options.getInteger("duracao") ?? DEFAULT_DURATION_HOURS;
  const allowMultiselect = interaction.options.getBoolean("varias_respostas") ?? false;
  const prize = interaction.options.getString("premio")?.trim() || null;

  const channel = interaction.channel;
  const ping = buildAnnouncePing(interaction.guild, cfg);
  const needed = [Flags.ViewChannel, Flags.SendMessages, Flags.SendPolls];
  if (ping.needsMentionEveryone) needed.push(Flags.MentionEveryone);
  const missing = missingPermissions(channel, interaction.guild.members.me, needed);
  if (missing.length) {
    return interaction.editReply({
      embeds: [errorEmbed(`O bot não consegue publicar a enquete em ${channel} (falta: ${formatPermissionList(missing)}).`)],
    });
  }

  const { question, intro } = splitQuestion(text);
  const content = [ping.content, intro, prize && `🎁 **Prêmio:** ${prize}`].filter(Boolean).join("\n");
  let message;
  try {
    message = await channel.send({
      content: content || undefined,
      poll: buildDiscordPoll({ question, answers, hours, allowMultiselect }),
      allowedMentions: ping.allowedMentions,
    });
  } catch (err) {
    console.error("[enquete] O Discord recusou a enquete:", err);
    return interaction.editReply({ embeds: [errorEmbed(sendErrorText(err))] });
  }

  setPoll(message.id, {
    guildId: interaction.guildId,
    channelId: channel.id,
    question: text,
    native: true,
    closed: false,
    createdAt: Date.now(),
    expiresAt: message.poll?.expiresTimestamp ?? Date.now() + hours * 3_600_000,
  });

  return interaction.editReply({
    embeds: [successEmbed(`Enquete publicada; ela fecha sozinha em ${durationLabel(hours)}.${longNote(intro)} [Ver a enquete](${message.url})`)],
  });
}

function longNote(intro) {
  return intro ? ` A pergunta passou de ${QUESTION_MAX_LENGTH} letras: o texto foi em cima da enquete, que pergunta "${LONG_TEXT_QUESTION}".` : "";
}

function sendErrorText(err) {
  if (err?.code === RESTJSONErrorCodes.MissingPermissions) {
    return "O bot não tem permissão para criar enquetes neste canal (**Criar enquetes**).";
  }
  if (err?.code === RESTJSONErrorCodes.InvalidFormBodyOrContentType) {
    return /emoji/i.test(err.message)
      ? "O Discord não aceitou um dos emojis das opções. Use emojis comuns ou do próprio servidor."
      : "O Discord recusou a enquete. Confira a pergunta e as opções.";
  }
  return "Não consegui publicar a enquete agora. Tente de novo em instantes.";
}

async function closePoll(interaction) {
  const messageId = interaction.options.getString("mensagem_id")?.trim();
  const poll = messageId ? getPoll(messageId) : null;
  const entry = messageId ? (poll ? { messageId, poll } : null) : findLatestOpenPoll(interaction.guildId);

  if (!entry || entry.poll.guildId !== interaction.guildId) {
    return interaction.editReply({ embeds: [errorEmbed("Nenhuma enquete aberta foi encontrada.")] });
  }
  if (isPollClosed(entry.poll)) {
    return interaction.editReply({ embeds: [errorEmbed("Esta enquete já está encerrada.")] });
  }

  const found = await fetchPollMessage(interaction.client, entry);
  return entry.poll.native ? closeDiscordPoll(interaction, entry, found) : closeButtonPoll(interaction, entry, found);
}

// { message } quando achou; gone: a mensagem ou o canal foram apagados (não adianta tentar de novo).
async function fetchPollMessage(client, entry) {
  try {
    const channel = await client.channels.fetch(entry.poll.channelId);
    return { message: await channel.messages.fetch(entry.messageId), gone: false };
  } catch (err) {
    return { message: null, gone: MESSAGE_GONE.has(err?.code) };
  }
}

async function closeDiscordPoll(interaction, entry, { message, gone }) {
  const markClosed = () => updatePoll(entry.messageId, (p) => {
    p.closed = true;
  });

  if (!message) {
    if (gone) markClosed();
    const text = gone ? "A mensagem dessa enquete foi apagada." : "Não consegui achar a enquete agora. Tente de novo em instantes.";
    return interaction.editReply({ embeds: [errorEmbed(text)] });
  }
  const { poll } = message;
  if (!poll || poll.resultsFinalized || (poll.expiresTimestamp !== null && poll.expiresTimestamp <= Date.now())) {
    markClosed();
    return interaction.editReply({ embeds: [errorEmbed("Esta enquete já está encerrada.")] });
  }

  try {
    await poll.end();
  } catch (err) {
    console.error("[enquete] Falha ao encerrar a enquete:", err);
    return interaction.editReply({ embeds: [errorEmbed("Não consegui encerrar a enquete agora. Tente de novo em instantes.")] });
  }
  markClosed();
  return interaction.editReply({ embeds: [successEmbed(`Enquete encerrada; o Discord mostra o resultado final no canal. [Ver a enquete](${message.url})`)] });
}

async function closeButtonPoll(interaction, entry, { message }) {
  const updated = updatePoll(entry.messageId, (p) => {
    p.closed = true;
  });
  if (message) {
    await message.edit({ embeds: [buildPollEmbed(updated)], components: buildPollButtons(updated.options, true) }).catch(() => {});
  }
  return interaction.editReply({ embeds: [successEmbed("Enquete encerrada.")] });
}
