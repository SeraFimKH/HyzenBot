import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown } from "discord.js";
import { config } from "../config.js";
import { findViolationsAfter, latestViolationId } from "../database/anticheatViolations.js";
import { JsonStore } from "../database/jsonStore.js";
import { discordTimestamp } from "../utils/format.js";
import { broadcastLog, logChannelIds } from "../utils/staffLog.js";

// The anticheat's suspects, for the staff on Discord (the anticheatLog channel: /config canal or /painel → Moderação).
// The game's anticheat writes every violation with the player's suspicion score right after it (0-100, in its five
// levels). A player whose score reaches FROM_LEVEL gets one message, kept up to date while the detections go on: the
// score now and the highest, where, the detections so far, and a button to the player's anticheat tab on the site. A
// rise to the next level is also said under it. A streak ends after STREAK_GAP_MS without detections; the next one is a
// new message. The same sweep as the other feeds: new rows by id, every few seconds. Never a check's measurements or
// limits, as in the game's own alerts.

const CHANNEL = "anticheatLog";
const SWEEP_INTERVAL_MS = 15_000;
const BATCH_SIZE = 500;
// Violations older than this when read (the bot was off) are left to the site.
const STALE_MINUTES = 120;
const STREAK_GAP_MS = 60 * 60_000;
// While detections keep coming without a new level, the message is brought up to date at most this often.
const REFRESH_MS = 2 * 60_000;
const SHOWN_CHECKS = 6;

// The plugin's SuspicionLevel (the score each starts at) with its names (messages.yml "nivel").
const LEVELS = [
  { from: 0, name: "Normal", emoji: "🟢", color: 0x57f287 },
  { from: 20, name: "Suspeita pequena", emoji: "🟡", color: 0xfee75c },
  { from: 40, name: "Suspeita moderada", emoji: "🟠", color: 0xe67e22 },
  { from: 60, name: "Suspeita alta", emoji: "🔴", color: 0xed4245 },
  { from: 80, name: "Suspeita crítica", emoji: "⛔", color: 0x992d22 },
];
// "Suspeita alta": the same as the game's own warning on Discord (alertas.discord-a-partir-de, "alto" by default).
const FROM_LEVEL = 3;

// The plugin's names for its checks (messages.yml "check.<id>.nome"). A check added there shows by its id until it is
// added here.
const CHECK_NAMES = {
  reach: "Reach",
  "killaura-braco": "KillAura (sem balançar)",
  "killaura-multi": "KillAura (vários alvos)",
  "killaura-angulo": "KillAura (ângulo)",
  "killaura-parede": "KillAura (através da parede)",
  "autoclicker-cps": "AutoClicker (CPS)",
  "autoclicker-padrao": "AutoClicker (padrão repetido)",
  "autoclicker-ritmo": "AutoClicker (ritmo)",
  "aim-arredondado": "Aim",
  "aim-snap": "Aim (virada exata)",
  "aim-assistido": "Aim assist (reação)",
  "aim-robotico": "Aim (mira robótica)",
  "aim-troca-de-alvo": "Aim (troca de alvo)",
  "aim-precisao": "Precisão anormal",
  antikb: "Anti-KB",
  "antikb-horizontal": "Anti-KB (para trás)",
  speed: "Speed",
  fly: "Fly",
  "fly-habilidade": "Fly (voo de criativo)",
  "fly-pulo-no-ar": "Fly (pulo no ar)",
  noslow: "NoSlow",
  timer: "Timer",
  "pacote-invalido": "Pacote inválido",
  "quebra-rapida": "Quebra rápida",
  "quebra-parede": "Quebra através da parede",
};

const INPUTS = { MOUSE: "mouse e teclado", TOUCH: "toque (celular)", GAME_PAD: "controle" };
// The check's mode for this player (the evidence's "modo"): the anticheat holds them to tighter limits.
const MODES = {
  sensivel: "Está no modo sensível: o anticheat usa limites mais justos para ele.",
  "ja-banido": "Já foi banido por hack antes: o anticheat usa limites mais justos para ele.",
};

// lastId: the violations' id watermark. streaks: player key → their detections since the first one in a while:
// { playerId, name, server, since and at (first and last detection, on the game's clock), seenAt (the bot's), score
// (now), peak, level (the highest so far), shownLevel (the one the message shows), tried (the level a post was tried
// at), checks: { checkId: count }, last, mode, messages: [[channelId, messageId]], editedAt, dirty }.
const store = new JsonStore("anticheatFeed.json", { lastId: null, streaks: {} });
let sweeping = false;

export function startAnticheatFeed(client) {
  setInterval(() => {
    if (sweeping || !client.isReady()) return;
    sweeping = true;
    sweep(client)
      .catch((err) => console.error("[anticheatFeed] sweep failed", err.message))
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}

async function sweep(client) {
  const streaks = store.get("streaks", {});
  let changed = false;
  for (const row of await readNew()) {
    if (row.stale) continue;
    count(streaks, row);
    changed = true;
  }
  for (const [key, streak] of Object.entries(streaks)) {
    const over = Date.now() - streak.seenAt > STREAK_GAP_MS;
    await safely(`suspect ${streak.name}`, async () => {
      if (await show(client, streak, over)) changed = true;
    });
    if (over) {
      delete streaks[key];
      changed = true;
    }
  }
  if (changed) store.set("streaks", streaks);
}

// Rows written since the saved id, oldest first; the first run ever starts from the newest row.
async function readNew() {
  const lastId = store.get("lastId", null);
  if (lastId === null) {
    store.set("lastId", await latestViolationId());
    return [];
  }
  const rows = await findViolationsAfter(lastId, { staleMinutes: STALE_MINUTES, limit: BATCH_SIZE });
  if (rows.length) store.set("lastId", rows[rows.length - 1].id);
  return rows;
}

function count(streaks, row) {
  const at = new Date(row.created_at).getTime();
  let streak = streaks[row.player_key];
  if (streak && at - streak.at > STREAK_GAP_MS) streak = null;
  if (!streak) {
    streak = { since: at, at, peak: 0, level: 0, shownLevel: null, tried: null, checks: {}, messages: [], editedAt: 0 };
    streaks[row.player_key] = streak;
  }
  const score = Number(row.score);
  streak.playerId = row.player_id;
  streak.name = row.player_name;
  streak.server = row.server;
  streak.at = Math.max(streak.at, at);
  streak.seenAt = Date.now();
  streak.score = score;
  streak.peak = Math.max(streak.peak, score);
  streak.level = Math.max(streak.level, levelOf(score));
  streak.checks[row.check_id] = (streak.checks[row.check_id] ?? 0) + 1;
  streak.last = { check: row.check_id, vl: row.violation_level, ping: row.ping, input: row.input_mode, at };
  if (row.mode) streak.mode = row.mode;
  streak.dirty = true;
}

// The streak's message as it should be: posted once it reaches FROM_LEVEL, raised (and said under it) at a new level,
// otherwise brought up to date every REFRESH_MS, and one last time when the streak ends (`last`). Resolves to whether
// the streak changed.
async function show(client, streak, last) {
  if (streak.level < FROM_LEVEL) return false;
  if (!streak.messages.length) {
    if (last || streak.tried === streak.level) return false;
    const posted = await broadcastLog(client, CHANNEL, suspectMessage(streak));
    if (!posted.length) {
      // No channel set: tried again next sweep, so a channel set now still gets the suspects of the moment. A channel
      // that refused the post (the bot can't send there): tried again only at a new level, not every sweep.
      if (!logChannelIds(client, CHANNEL).length) return false;
      streak.tried = streak.level;
      return true;
    }
    streak.messages = posted.map((message) => [message.channelId, message.id]);
    markShown(streak);
    return true;
  }
  const rose = streak.level > streak.shownLevel;
  if (!rose && !(streak.dirty && (last || Date.now() - streak.editedAt >= REFRESH_MS))) return false;
  const payload = suspectMessage(streak);
  for (const [channelId, messageId] of streak.messages) {
    const message = await fetchMessage(client, channelId, messageId);
    if (!message) continue;
    await editMessage(message, payload);
    if (rose) await replyRise(message, streak);
  }
  markShown(streak);
  return true;
}

function markShown(streak) {
  streak.shownLevel = streak.level;
  streak.editedAt = Date.now();
  streak.dirty = false;
}

function suspectMessage(streak) {
  const highest = LEVELS[streak.level];
  const now = LEVELS[levelOf(streak.score)];
  const embed = new EmbedBuilder()
    .setColor(highest.color)
    .setTitle(`🛡️ Suspeito no anticheat · ${streak.name}`)
    .setDescription(
      `**${escapeMarkdown(streak.name)}** chegou a **${highest.name}** (${Math.round(streak.peak)}/100). ` +
        `Veja no jogo com \`/hyzen jogador ${streak.name}\`${streak.playerId ? " ou no site" : ""}.`,
    )
    .addFields(
      { name: "Suspeita agora", value: `${now.emoji} ${now.name} · ${Math.round(streak.score)}/100`, inline: true },
      { name: "Servidor", value: escapeMarkdown(streak.server), inline: true },
      { name: "Desde", value: discordTimestamp(streak.since, "R"), inline: true },
      { name: "Detecções", value: checksText(streak.checks) },
      { name: "Última detecção", value: lastText(streak.last) },
    )
    .setFooter({ text: "Hyzen Network · Anticheat" })
    .setTimestamp(new Date(streak.at));
  if (MODES[streak.mode]) embed.addFields({ name: "Atenção", value: MODES[streak.mode] });

  const components = [];
  if (streak.playerId) {
    const site = new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel("Ver no site")
      .setURL(`${config.siteUrl}/admin/players/${streak.playerId}?tab=anticheat`);
    components.push(new ActionRowBuilder().addComponents(site));
  }
  return { embeds: [embed], components, allowedMentions: { parse: [] } };
}

// The streak's detections, the most frequent first.
function checksText(checks) {
  const sorted = Object.entries(checks).sort(([, a], [, b]) => b - a);
  const lines = sorted.slice(0, SHOWN_CHECKS).map(([id, times]) => `• ${checkName(id)} · ${times}×`);
  if (sorted.length > SHOWN_CHECKS) lines.push(`• e mais ${sorted.length - SHOWN_CHECKS} tipo(s)`);
  return lines.join("\n").slice(0, 1024);
}

function lastText(last) {
  const parts = [checkName(last.check), `VL ${last.vl}`, `ping ${last.ping} ms`];
  if (INPUTS[last.input]) parts.push(INPUTS[last.input]);
  parts.push(discordTimestamp(last.at, "R"));
  return parts.join(" · ");
}

function checkName(id) {
  return CHECK_NAMES[id] ?? id;
}

function levelOf(score) {
  let level = 0;
  LEVELS.forEach((candidate, index) => {
    if (score >= candidate.from) level = index;
  });
  return level;
}

async function replyRise(message, streak) {
  const level = LEVELS[streak.level];
  try {
    await message.reply({
      content: `${level.emoji} **${escapeMarkdown(streak.name)}** subiu para **${level.name}** (${Math.round(streak.peak)}/100).`,
      allowedMentions: { parse: [], repliedUser: false },
    });
  } catch (err) {
    console.error(`[anticheatFeed] could not reply to message ${message.id}`, err.message);
  }
}

async function editMessage(message, payload) {
  try {
    await message.edit(payload);
  } catch (err) {
    console.error(`[anticheatFeed] could not edit message ${message.id}`, err.message);
  }
}

async function fetchMessage(client, channelId, messageId) {
  try {
    const channel = await client.channels.fetch(channelId);
    return await channel.messages.fetch(messageId);
  } catch {
    // Deleted by someone, or the bot lost access to the channel: the streak goes on without it.
    return null;
  }
}

async function safely(label, handle) {
  try {
    await handle();
  } catch (err) {
    console.error(`[anticheatFeed] failed on ${label}`, err.message);
  }
}
