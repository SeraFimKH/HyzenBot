// A enquete nativa do Discord (a mesma que um membro cria pelo "+" do chat): o próprio Discord mostra as barras,
// a porcentagem, quem votou e encerra sozinho no fim do prazo.

// Limites do Discord para enquetes.
export const MAX_ANSWERS = 10;
export const QUESTION_MAX_LENGTH = 300;
// O que a staff pode escrever na pergunta. Passando dos 300 do Discord, o texto inteiro vai na mensagem, logo acima da
// enquete, e a enquete pergunta só LONG_TEXT_QUESTION. Cabe junto com o cargo e o prêmio nos 2000 de uma mensagem.
export const QUESTION_INPUT_MAX_LENGTH = 1400;
export const LONG_TEXT_QUESTION = "O que você acha?";
export const ANSWER_MAX_LENGTH = 55;
// O texto que a staff digita pode trazer um emoji na frente (um emoji do servidor ocupa uns 30 caracteres).
export const ANSWER_INPUT_MAX_LENGTH = 100;

// Os prazos que o Discord oferece, mais o máximo que ele aceita (32 dias). Valores em horas.
export const DURATION_CHOICES = [
  { name: "1 hora", value: 1 },
  { name: "4 horas", value: 4 },
  { name: "8 horas", value: 8 },
  { name: "1 dia", value: 24 },
  { name: "3 dias", value: 72 },
  { name: "1 semana", value: 168 },
  { name: "2 semanas", value: 336 },
  { name: "32 dias (o máximo)", value: 768 },
];
export const DEFAULT_DURATION_HOURS = 24;

// Um emoji do servidor (<:nome:id> ou <a:nome:id>) ou um emoji comum (com tom de pele, juntados por ZWJ, bandeiras e
// números com moldura), seguido do texto da opção. Símbolos que só viram emoji com o FE0F (©, ✔) precisam dele:
// sem ele o Discord não reconhece, e o símbolo fica no texto.
const PICTOGRAPH = "(?:\\p{Emoji_Presentation}|\\p{Extended_Pictographic}\\uFE0F)\\p{Emoji_Modifier}?";
const LEADING_EMOJI = new RegExp(
  "^(<a?:\\w{2,32}:\\d{17,20}>" +
    "|\\p{Regional_Indicator}{2}" +
    "|[#*0-9]\\uFE0F?\\u20E3" +
    `|${PICTOGRAPH}(?:\\u200D(?:${PICTOGRAPH}|\\p{Extended_Pictographic}))*)` +
    "\\s*([\\s\\S]*)$",
  "u",
);

/** "✅ Gostei da ideia" → { text: "Gostei da ideia", emoji: "✅" }; sem emoji na frente, só o texto. */
export function parseAnswer(raw) {
  const value = raw.trim();
  const match = LEADING_EMOJI.exec(value);
  if (!match) return { text: value };
  return { text: match[2].trim(), emoji: match[1] };
}

/** O problema da opção para a staff corrigir, ou null quando o Discord aceita. */
export function answerProblem(answer, position) {
  if (!answer.text) return `A opção ${position} só tem o emoji. Escreva um texto depois dele.`;
  if (answer.text.length > ANSWER_MAX_LENGTH) {
    return `A opção ${position} tem ${answer.text.length} letras; o Discord aceita até ${ANSWER_MAX_LENGTH} por opção.`;
  }
  return null;
}

/** A pergunta da enquete e o texto que vai acima dela (intro null quando a pergunta cabe na enquete). */
export function splitQuestion(text) {
  return text.length <= QUESTION_MAX_LENGTH ? { question: text, intro: null } : { question: LONG_TEXT_QUESTION, intro: text };
}

export function durationLabel(hours) {
  return DURATION_CHOICES.find((choice) => choice.value === hours)?.name ?? `${hours} horas`;
}

export function buildDiscordPoll({ question, answers, hours, allowMultiselect }) {
  return {
    question: { text: question },
    answers: answers.map((answer) => (answer.emoji ? { text: answer.text, emoji: answer.emoji } : { text: answer.text })),
    duration: hours,
    allowMultiselect,
  };
}
