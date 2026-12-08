import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from "discord.js";
import { config } from "../config.js";
import { findDiscordIdByPlayerId } from "../database/auth.js";
import { JsonStore } from "../database/jsonStore.js";
import { findPlayerById } from "../database/players.js";
import { DISCORD_ORIGIN, PunishmentType, latestPunishmentId } from "../database/punishments.js";
import { findOverdueBans, findProofsAfter, latestProofId } from "../database/punishmentProofs.js";
import { discordTimestamp } from "../utils/format.js";
import { broadcastLog } from "../utils/staffLog.js";

// The proofs of punishments. Whoever bans someone — in the game, on the site, or with /ban here — has
// PROOF_DEADLINE_HOURS to post on the site (admin → Punições → the ban's page) the video, image or link that shows
// what the player did. The ban's post in the bans log carries a "Prova" field: pending with its deadline, then the
// proof once it comes (and a reply under the post with it), or late once the time is up (with a reply that mentions
// who banned, when their Discord is known). A punishment whose post isn't followed (the bot restarted after a week,
// the post was deleted) gets a new message in its log channel instead. Same sweep as the punishment feed: new rows by
// id, every few seconds, a little late on purpose.

// The same as the site's config('hyzen.punishment_proofs.deadline_hours').
export const PROOF_DEADLINE_HOURS = 24;

const SWEEP_INTERVAL_MS = 15_000;
// Late bans are looked for less often: one more query a sweep for something counted in hours.
const OVERDUE_EVERY_MS = 5 * 60_000;
const SETTLE_SECONDS = 10;
const STALE_HOURS = 6;
const BATCH_SIZE = 25;
// A ban is called late while it's at most this many hours past its deadline: after the bot was off for longer, it's
// too late to matter.
const OVERDUE_WINDOW_HOURS = 48;
// How long a ban's post is followed to show its proof.
const FOLLOW_DAYS = 7;
const HOUR_MS = 60 * 60 * 1000;

const PROOF_COLOR = 0x57f287;
const LATE_COLOR = 0xed4245;
const FIELD = "Prova";

const KINDS = {
  video: { emoji: "🎬", label: "Vídeo" },
  image: { emoji: "🖼️", label: "Imagem" },
  link: { emoji: "🔗", label: "Link" },
};

const CHANNELS = {
  [PunishmentType.BAN]: "banLog",
  [PunishmentType.TEMPBAN]: "banLog",
  [PunishmentType.MUTE]: "muteLog",
  [PunishmentType.TEMPMUTE]: "muteLog",
  [PunishmentType.WARN]: "warnLog",
};

const TYPE_NAMES = {
  [PunishmentType.BAN]: "Banimento",
  [PunishmentType.TEMPBAN]: "Banimento temporário",
  [PunishmentType.MUTE]: "Mute",
  [PunishmentType.TEMPMUTE]: "Mute temporário",
  [PunishmentType.WARN]: "Advertência",
};

// lastProofId: the proofs' id watermark. sinceId: only bans after this id are called late (the newest one when this
// first ran). warned: punishment id → when its lateness was posted. posts: punishment id → { at, messages:
// [[channelId, messageId]], staffDiscordId }, the posts of the bans still followed.
const store = new JsonStore("punishmentProofs.json", { lastProofId: null, sinceId: null, warned: {}, posts: {} });
let sweeping = false;

// The same rule as the site's PunishmentProofService::asksForProof (lifted bans aside): a ban given by a person — a
// staff member in the game or on the site, or someone with /ban here, who has no staff id when their Discord isn't
// linked to an account. The console's (the anticheat's) aren't asked for one.
export function asksForProof(punishment) {
  const ban = punishment.type === PunishmentType.BAN || punishment.type === PunishmentType.TEMPBAN;
  return ban && (punishment.staff_id !== null || punishment.server === DISCORD_ORIGIN);
}

// Where the staff posts the proof.
export function proofPageUrl(punishmentId) {
  return `${config.siteUrl}/admin/punishments/${punishmentId}`;
}

// The "Prova" field of a ban's post, before its proof comes.
export function pendingProofField(punishment) {
  return {
    name: FIELD,
    value: `⏳ Pendente · prazo ${discordTimestamp(deadlineOf(punishment.created_at), "R")}\n[Enviar no site](${proofPageUrl(punishment.id)})`,
  };
}

// The messages a ban was posted in (the punishment feed, /ban): its proof will show there. staffDiscordId: who gave
// it on Discord, mentioned if the proof is late.
export function followPunishmentPosts(punishmentId, messages, staffDiscordId = null) {
  const posted = messages.filter(Boolean);
  if (!posted.length) return;
  const posts = store.get("posts", {});
  posts[String(punishmentId)] = { at: Date.now(), messages: posted.map((m) => [m.channelId, m.id]), staffDiscordId };
  store.set("posts", posts);
}

export function startProofFeed(client) {
  let lastOverdue = 0;
  setInterval(() => {
    if (sweeping || !client.isReady()) return;
    sweeping = true;
    const overdue = Date.now() - lastOverdue >= OVERDUE_EVERY_MS;
    if (overdue) lastOverdue = Date.now();
    sweep(client, overdue)
      .catch((err) => console.error("[punishmentProofs] sweep failed", err.message))
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}

async function sweep(client, overdue) {
  const names = new Map();
  await safely("new proofs", async () => {
    for (const row of await readNewProofs()) {
      await safely(`proof #${row.id}`, () => announceProof(client, row, names));
    }
  });
  if (overdue) {
    await safely("late bans", () => warnLate(client, names));
  }
  forgetOld();
}

async function announceProof(client, row, names) {
  const channel = CHANNELS[row.type];
  if (!channel) return;

  const [player, poster] = await Promise.all([nameOf(row.player_id, names), personOf(client, row.posted_by, names)]);
  const kind = KINDS[row.evidence_type] ?? KINDS.link;
  const url = row.evidence_type === "link" ? row.evidence_link : `${config.siteUrl}/punicoes/prova/${row.token}`;
  const late = asksForProof(row) && new Date(row.created_at) > deadlineOf(row.punished_at);

  const embed = new EmbedBuilder()
    .setColor(PROOF_COLOR)
    .setTitle(`📎 Prova enviada · ${TYPE_NAMES[row.type]} de ${player}`)
    .addFields(
      { name: "Jogador", value: escape(player), inline: true },
      { name: "Enviada por", value: poster.text, inline: true },
      {
        name: "Prova",
        value: `${kind.emoji} ${kind.label}${row.evidence_size ? ` · ${megabytes(row.evidence_size)}` : ""}${late ? "\n⚠️ Depois do prazo" : ""}`,
        inline: true,
      },
      { name: "Motivo da punição", value: row.reason?.trim() || "—" },
    )
    .setFooter({ text: `Hyzen Network · Punição #${row.punishment_id}` })
    .setTimestamp(new Date(row.created_at));
  if (row.note?.trim()) embed.setDescription(quote(row.note));
  if (row.evidence_type === "image") embed.setImage(url);

  const buttons = [];
  if (isHttpUrl(url)) {
    buttons.push(button(row.evidence_type === "link" ? "Abrir o link da prova" : "Ver a prova", url));
  }
  buttons.push(button("Abrir no painel", proofPageUrl(row.punishment_id)));
  const payload = { embeds: [embed], components: [new ActionRowBuilder().addComponents(buttons)], allowedMentions: { parse: [] } };
  // A video file's address in the text makes Discord play it right in the channel.
  if (row.evidence_type === "video") payload.content = `🎬 Vídeo da prova: ${url}`;

  const shown = `✅ Enviada por ${poster.name}${late ? " (depois do prazo)" : ""}\n[Ver a prova](${url})`;
  const replied = await replyUnderPosts(client, row.punishment_id, payload, shown, row.evidence_type === "image" ? url : null);
  if (!replied) await broadcastLog(client, channel, payload);
}

// The bans out of time with no proof: their post is marked and the one who banned is mentioned under it.
async function warnLate(client, names) {
  const sinceId = store.get("sinceId", null);
  if (sinceId === null) {
    store.set("sinceId", await latestPunishmentId());
    return;
  }

  const warned = store.get("warned", {});
  const rows = await findOverdueBans({
    afterId: sinceId,
    deadlineHours: PROOF_DEADLINE_HOURS,
    windowHours: OVERDUE_WINDOW_HOURS,
    skipIds: Object.keys(warned),
    limit: BATCH_SIZE,
  });
  for (const row of rows) {
    // Marked before posting: a failure costs this warning, never repeats it every few minutes.
    warned[row.id] = Date.now();
    store.set("warned", warned);
    await safely(`late ban #${row.id}`, () => announceLate(client, row, names));
  }
}

async function announceLate(client, row, names) {
  const post = store.get("posts", {})[row.id];
  const staffDiscordId = post?.staffDiscordId ?? (row.staff_id !== null ? await findDiscordIdByPlayerId(row.staff_id) : null);
  const player = await nameOf(row.player_id, names);
  const staff = staffDiscordId ? `<@${staffDiscordId}>` : row.staff_id !== null ? `**${escape(await nameOf(row.staff_id, names))}**` : "A staff";
  const deadline = deadlineOf(row.created_at);

  const embed = new EmbedBuilder()
    .setColor(LATE_COLOR)
    .setTitle(`⏰ Prova atrasada · ${TYPE_NAMES[row.type]} de ${player}`)
    .setDescription(
      `${staff} baniu **${escape(player)}** ${discordTimestamp(row.created_at, "R")} e não enviou a prova no site. ` +
        `O prazo de ${PROOF_DEADLINE_HOURS} horas acabou ${discordTimestamp(deadline, "R")}.\n` +
        "Envie a prova agora, ou revogue o banimento se não houver.",
    )
    .addFields({ name: "Motivo", value: row.reason?.trim() || "—" })
    .setFooter({ text: `Hyzen Network · Punição #${row.id}` })
    .setTimestamp(deadline);
  const payload = {
    content: staffDiscordId ? `<@${staffDiscordId}>` : undefined,
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(button("Enviar a prova", proofPageUrl(row.id)))],
    allowedMentions: { users: staffDiscordId ? [staffDiscordId] : [], repliedUser: false },
  };

  const shown = `❌ Atrasada · o prazo acabou ${discordTimestamp(deadline, "R")}\n[Enviar no site](${proofPageUrl(row.id)})`;
  const replied = await replyUnderPosts(client, row.id, payload, shown, null);
  if (!replied) await broadcastLog(client, CHANNELS[row.type], payload);
}

// The punishment's followed posts get their "Prova" field set to `shown` (and the image, when the proof is one), and
// the payload as a reply under them. Resolves to how many replies were posted: 0 = no post to reply to.
async function replyUnderPosts(client, punishmentId, payload, shown, imageUrl) {
  const post = store.get("posts", {})[String(punishmentId)];
  if (!post) return 0;
  let replied = 0;
  for (const [channelId, messageId] of post.messages) {
    const message = await fetchMessage(client, channelId, messageId);
    if (!message) continue;
    await setProofField(message, shown, imageUrl);
    try {
      await message.reply({ ...payload, allowedMentions: { repliedUser: false, ...payload.allowedMentions } });
      replied++;
    } catch (err) {
      console.error(`[punishmentProofs] could not reply to message ${messageId}`, err.message);
    }
  }
  return replied;
}

async function setProofField(message, value, imageUrl) {
  const original = message.embeds[0];
  if (!original) return;
  const fields = original.fields.map(({ name, value: text, inline }) => ({ name, value: text, inline }));
  const field = { name: FIELD, value: value.slice(0, 1024) };
  const index = fields.findIndex((f) => f.name === FIELD);
  if (index >= 0) fields[index] = field;
  else fields.push(field);

  const embed = EmbedBuilder.from(original).setFields(fields);
  if (imageUrl) embed.setImage(imageUrl);
  try {
    await message.edit({ embeds: [embed] });
  } catch (err) {
    console.error(`[punishmentProofs] could not edit message ${message.id}`, err.message);
  }
}

async function fetchMessage(client, channelId, messageId) {
  try {
    const channel = await client.channels.fetch(channelId);
    return await channel.messages.fetch(messageId);
  } catch {
    // Deleted by someone, or the bot lost access to the channel.
    return null;
  }
}

// Same as the punishment feed: rows written since the saved id, oldest first, stopping at the first one still too
// recent; the id moves before anything is posted, and the first run ever starts from the newest row.
async function readNewProofs() {
  const lastId = store.get("lastProofId", null);
  if (lastId === null) {
    store.set("lastProofId", await latestProofId());
    return [];
  }

  const rows = await findProofsAfter(lastId, { settleSeconds: SETTLE_SECONDS, staleHours: STALE_HOURS, limit: BATCH_SIZE });
  const settled = [];
  for (const row of rows) {
    if (!row.settled) break;
    settled.push(row);
  }
  if (settled.length) {
    store.set("lastProofId", settled[settled.length - 1].id);
  }
  return settled.filter((row) => !row.stale);
}

function forgetOld() {
  const now = Date.now();
  const posts = store.get("posts", {});
  const warned = store.get("warned", {});
  const oldPosts = Object.keys(posts).filter((id) => posts[id].at < now - FOLLOW_DAYS * 24 * HOUR_MS);
  // A ban leaves the late window this long after its warning, so it can't be read again.
  const oldWarned = Object.keys(warned).filter((id) => warned[id] < now - (OVERDUE_WINDOW_HOURS + 24) * HOUR_MS);
  if (oldPosts.length) {
    oldPosts.forEach((id) => delete posts[id]);
    store.set("posts", posts);
  }
  if (oldWarned.length) {
    oldWarned.forEach((id) => delete warned[id]);
    store.set("warned", warned);
  }
}

function deadlineOf(createdAt) {
  return new Date(new Date(createdAt).getTime() + PROOF_DEADLINE_HOURS * HOUR_MS);
}

async function safely(label, handle) {
  try {
    await handle();
  } catch (err) {
    console.error(`[punishmentProofs] failed on ${label}`, err.message);
  }
}

async function nameOf(playerId, names) {
  const key = String(playerId);
  if (!names.has(key)) {
    const player = await findPlayerById(playerId);
    names.set(key, player ? player.name : `#${playerId}`);
  }
  return names.get(key);
}

// Who posted a proof: the game name, and the Discord account they linked with /verificar.
async function personOf(client, playerId, names) {
  if (playerId === null) return { name: "alguém da equipe", text: "Alguém da equipe" };
  const name = await nameOf(playerId, names);
  const discordId = await findDiscordIdByPlayerId(playerId);
  return { name, text: discordId ? `**${escape(name)}**\n<@${discordId}>` : `**${escape(name)}**` };
}

function button(label, url) {
  return new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url);
}

// Each line as a Discord quote, within the description's limit.
function quote(text) {
  const clean = (text || "").trim().slice(0, 1500);
  return clean ? clean.split(/\r?\n/).map((line) => `> ${line}`).join("\n") : "—";
}

// Names can carry Discord markdown (an underscore in a nick).
function escape(text) {
  return text.replace(/([\\*_`~|>])/g, "\\$1");
}

function megabytes(bytes) {
  return `${(Number(bytes) / 1048576).toFixed(1).replace(".", ",")} MB`;
}

function isHttpUrl(url) {
  try {
    return ["http:", "https:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}
