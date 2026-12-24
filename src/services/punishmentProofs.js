import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, SnowflakeUtil } from "discord.js";
import { config } from "../config.js";
import { findDiscordIdByPlayerId } from "../database/auth.js";
import { JsonStore } from "../database/jsonStore.js";
import { findPlayerById } from "../database/players.js";
import { DISCORD_ORIGIN, PunishmentType, latestPunishmentId } from "../database/punishments.js";
import { findOverdueBans, findProofEditsAfter, findProofsAfter, latestProofId } from "../database/punishmentProofs.js";
import { discordTimestamp } from "../utils/format.js";
import { broadcastLog, logChannelIds } from "../utils/staffLog.js";

// The proofs of punishments. Whoever bans someone — in the game, on the site, or with /ban here — has
// PROOF_DEADLINE_HOURS to post on the site (admin → Punições → the ban's page) the video, image or link that shows
// what the player did. The ban's post in the bans log carries a "Prova" field: pending with its deadline, then the
// proof once it comes (and a reply under the post with it), or late once the time is up (with a reply that mentions
// who banned, when their Discord is known). A punishment whose post isn't followed (the bot restarted after a week,
// the post was deleted) gets a new message in its log channel instead. Same sweep as the punishment feed: new rows by
// id, every few seconds, a little late on purpose.
// A proof edited on the site (a censored image, another file or link, the note) takes the old one's place in the
// messages that showed it: its own messages are edited, and so is a ban's post whose "Prova" field or image showed it.
// The site gives a new file a new address, so Discord shows the new one and not what it kept of the old.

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
// How long a proof's messages are kept, to be edited with it.
const ANNOUNCED_DAYS = 30;
// A proof posted before the bot kept its messages: they are looked for among this many messages from a minute before
// the proof on.
const SEARCH_LIMIT = 100;
const SEARCH_LEAD_MS = 60_000;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

const PROOF_COLOR = 0x57f287;
const LATE_COLOR = 0xed4245;
const FIELD = "Prova";
const PANEL_LABEL = "Abrir no painel";
const TITLE_MARK = "📎 Prova";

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

// lastProofId: the proofs' id watermark. lastEdit: the edits' watermark ({ at, id }). sinceId: only bans after this
// id are called late (the newest one when this first ran). warned: punishment id → when its lateness was posted.
// posts: punishment id → { at, messages: [[channelId, messageId]], staffDiscordId }, the posts of the bans still
// followed. announced: proof id → { at, url, messages, posts }, where each proof was shown (its own messages, and the
// ban's posts that may show it) and at which address.
const store = new JsonStore("punishmentProofs.json", {
  lastProofId: null,
  lastEdit: null,
  sinceId: null,
  warned: {},
  posts: {},
  announced: {},
});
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
  posts[String(punishmentId)] = { at: Date.now(), messages: idsOf(posted), staffDiscordId };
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
  await safely("edited proofs", async () => {
    for (const row of await readEditedProofs()) {
      await safely(`edit of proof #${row.id}`, () => updateProof(client, row, names));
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
  const proof = proofMessage(row, player, poster, null);
  const { replies, posts } = await replyUnderPosts(client, row.punishment_id, proof.payload, proof.shown, proof.image);
  const messages = replies.length ? replies : await broadcastLog(client, channel, proof.payload);
  remember(row.id, proof.url, idsOf(messages), posts);
}

// An edited proof: its messages show it as it is now. Where they are no longer (deleted, or posted before the bot
// kept them and not found), it is posted again, as a new proof would be.
async function updateProof(client, row, names) {
  const channel = CHANNELS[row.type];
  if (!channel) return;

  const [player, poster, editor] = await Promise.all([
    nameOf(row.player_id, names),
    personOf(client, row.posted_by, names),
    personOf(client, row.edited_by, names),
  ]);
  const proof = proofMessage(row, player, poster, editor);
  const known = store.get("announced", {})[row.id] ?? (await findOldMessages(client, row, channel));
  const posts = followedPosts(row.punishment_id, known?.posts ?? []);

  const edited = [];
  for (const [channelId, messageId] of known?.messages ?? []) {
    const message = await fetchMessage(client, channelId, messageId);
    if (message && (await editMessage(message, { ...proof.payload, content: proof.payload.content ?? null }))) {
      edited.push(message);
    }
  }
  if (known?.url) {
    for (const [channelId, messageId] of posts) {
      const message = await fetchMessage(client, channelId, messageId);
      if (message) await showInstead(message, known.url, proof);
    }
  }
  if (edited.length) {
    remember(row.id, proof.url, idsOf(edited), posts);
    return;
  }

  const { replies } = await replyUnderPosts(client, row.punishment_id, proof.payload, proof.shown, proof.image);
  const messages = replies.length ? replies : await broadcastLog(client, channel, proof.payload);
  remember(row.id, proof.url, idsOf(messages), posts);
}

// A proof's own message, and what a ban's post shows of it (`shown` for its "Prova" field, `image` for its picture,
// undefined when the proof isn't one). `editor`: who edited it, when it was.
function proofMessage(row, player, poster, editor) {
  const kind = KINDS[row.evidence_type] ?? KINDS.link;
  const url = row.evidence_type === "link" ? row.evidence_link : `${config.siteUrl}/punicoes/prova/${row.token}`;
  const late = asksForProof(row) && new Date(row.created_at) > deadlineOf(row.punished_at);

  const fields = [
    { name: "Jogador", value: escape(player), inline: true },
    { name: "Enviada por", value: poster.text, inline: true },
    {
      name: "Prova",
      value: `${kind.emoji} ${kind.label}${row.evidence_size ? ` · ${megabytes(row.evidence_size)}` : ""}${late ? "\n⚠️ Depois do prazo" : ""}`,
      inline: true,
    },
  ];
  if (editor) {
    fields.push({ name: "Editada por", value: `${editor.text}\n${discordTimestamp(row.edited_at, "R")}`, inline: true });
  }
  fields.push({ name: "Motivo da punição", value: row.reason?.trim() || "—" });

  // The proof's time, never the edit's: it is how a message from before the bot kept them is found again.
  const embed = new EmbedBuilder()
    .setColor(PROOF_COLOR)
    .setTitle(`${TITLE_MARK} ${editor ? "editada" : "enviada"} · ${TYPE_NAMES[row.type]} de ${player}`)
    .addFields(fields)
    .setFooter({ text: footerOf(row.punishment_id) })
    .setTimestamp(new Date(row.created_at));
  if (row.note?.trim()) embed.setDescription(quote(row.note));
  if (row.evidence_type === "image") embed.setImage(url);

  const buttons = [];
  if (isHttpUrl(url)) {
    buttons.push(button(row.evidence_type === "link" ? "Abrir o link da prova" : "Ver a prova", url));
  }
  buttons.push(button(PANEL_LABEL, proofPageUrl(row.punishment_id)));
  const payload = { embeds: [embed], components: [new ActionRowBuilder().addComponents(buttons)], allowedMentions: { parse: [] } };
  // A video file's address in the text makes Discord play it right in the channel.
  if (row.evidence_type === "video") payload.content = `🎬 Vídeo da prova: ${url}`;

  const by = `✅ Enviada por ${poster.name}${late ? " (depois do prazo)" : ""}${editor ? ` · editada por ${editor.name}` : ""}`;
  return { url, payload, shown: `${by}\n[Ver a prova](${url})`, image: row.evidence_type === "image" ? url : undefined };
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
    .setFooter({ text: footerOf(row.id) })
    .setTimestamp(deadline);
  const payload = {
    content: staffDiscordId ? `<@${staffDiscordId}>` : undefined,
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(button("Enviar a prova", proofPageUrl(row.id)))],
    allowedMentions: { users: staffDiscordId ? [staffDiscordId] : [], repliedUser: false },
  };

  const shown = `❌ Atrasada · o prazo acabou ${discordTimestamp(deadline, "R")}\n[Enviar no site](${proofPageUrl(row.id)})`;
  const { replies } = await replyUnderPosts(client, row.id, payload, shown, undefined);
  if (!replies.length) await broadcastLog(client, CHANNELS[row.type], payload);
}

// The punishment's followed posts get their "Prova" field set to `shown` (and their image to `image`, when given),
// and the payload as a reply under them. Resolves to the replies posted (none: no post to reply to) and the posts
// found, as [channelId, messageId].
async function replyUnderPosts(client, punishmentId, payload, shown, image) {
  const post = store.get("posts", {})[String(punishmentId)];
  const replies = [];
  const posts = [];
  for (const [channelId, messageId] of post?.messages ?? []) {
    const message = await fetchMessage(client, channelId, messageId);
    if (!message) continue;
    posts.push([channelId, messageId]);
    await setProofField(message, shown, image);
    try {
      replies.push(await message.reply({ ...payload, allowedMentions: { repliedUser: false, ...payload.allowedMentions } }));
    } catch (err) {
      console.error(`[punishmentProofs] could not reply to message ${messageId}`, err.message);
    }
  }
  return { replies, posts };
}

// A ban's post whose "Prova" field or image showed the proof at `oldUrl` shows the edited one there instead; one that
// shows another proof (posted after it) stays as it is.
async function showInstead(message, oldUrl, proof) {
  const embed = message.embeds[0];
  if (!embed) return;
  const inField = Boolean(embed.fields.find((field) => field.name === FIELD)?.value.includes(oldUrl));
  const inImage = embed.image?.url === oldUrl;
  if (!inField && !inImage) return;
  await setProofField(message, inField ? proof.shown : undefined, inImage ? (proof.image ?? null) : undefined);
}

// The post's "Prova" field becomes `value`, and its image `image` (null: none); undefined leaves either as it is.
async function setProofField(message, value, image) {
  const original = message.embeds[0];
  if (!original) return;
  const embed = EmbedBuilder.from(original);
  if (value !== undefined) {
    const fields = original.fields.map(({ name, value: text, inline }) => ({ name, value: text, inline }));
    const field = { name: FIELD, value: value.slice(0, 1024) };
    const index = fields.findIndex((f) => f.name === FIELD);
    if (index >= 0) fields[index] = field;
    else fields.push(field);
    embed.setFields(fields);
  }
  if (image !== undefined) embed.setImage(image);
  await editMessage(message, { embeds: [embed] });
}

async function editMessage(message, payload) {
  try {
    await message.edit(payload);
    return true;
  } catch (err) {
    console.error(`[punishmentProofs] could not edit message ${message.id}`, err.message);
    return false;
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

// A proof posted before the bot kept its messages: they are the bot's own, with its punishment in the footer and its
// time (never an edit's), among the first messages after it in the log channels and under the ban's posts. The address
// they showed it at comes from their button. Null when none is found.
async function findOldMessages(client, row, channelKey) {
  const sentAt = new Date(row.created_at).getTime();
  const footer = footerOf(row.punishment_id);
  const after = SnowflakeUtil.generate({ timestamp: sentAt - SEARCH_LEAD_MS }).toString();
  const followed = store.get("posts", {})[String(row.punishment_id)]?.messages ?? [];
  const channelIds = new Set([...logChannelIds(client, channelKey), ...followed.map(([channelId]) => channelId)]);

  const found = [];
  for (const channelId of channelIds) {
    for (const message of await messagesAfter(client, channelId, after)) {
      const embed = message.embeds[0];
      if (message.author.id !== client.user.id || embed?.footer?.text !== footer || !embed.title?.startsWith(TITLE_MARK)) continue;
      if (new Date(embed.timestamp).getTime() === sentAt) found.push(message);
    }
  }
  if (!found.length) return null;
  return { url: found.map(proofUrlOf).find(Boolean) ?? null, messages: idsOf(found), posts: followed };
}

async function messagesAfter(client, channelId, after) {
  try {
    const channel = await client.channels.fetch(channelId);
    if (!channel?.isTextBased()) return [];
    return [...(await channel.messages.fetch({ after, limit: SEARCH_LIMIT })).values()];
  } catch (err) {
    console.error(`[punishmentProofs] could not read channel ${channelId}`, err.message);
    return [];
  }
}

// The address a proof's message opened: its button (the panel's aside), or its image.
function proofUrlOf(message) {
  const buttons = message.components.flatMap((row) => row.components ?? []);
  return buttons.find((component) => component.url && component.label !== PANEL_LABEL)?.url ?? message.embeds[0]?.image?.url ?? null;
}

// The ban's posts that may show a proof: those kept with it and those still followed, each once.
function followedPosts(punishmentId, kept) {
  const followed = store.get("posts", {})[String(punishmentId)]?.messages ?? [];
  const posts = [];
  for (const [channelId, messageId] of [...kept, ...followed]) {
    if (!posts.some(([, id]) => id === messageId)) posts.push([channelId, messageId]);
  }
  return posts;
}

function remember(proofId, url, messages, posts) {
  if (!messages.length && !posts.length) return;
  const announced = store.get("announced", {});
  announced[proofId] = { at: Date.now(), url, messages, posts };
  store.set("announced", announced);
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
  const settled = settledOf(rows);
  if (settled.length) {
    store.set("lastProofId", settled[settled.length - 1].id);
  }
  return settled.filter((row) => !row.stale);
}

// The same for edits, by when they were made: an edit made while the bot was off is still shown, however late. The
// first run starts ANNOUNCED_DAYS back, not at the newest edit: edits made before the bot had this (the site updated
// first) are still shown, and older ones, whose messages are no longer kept, are not brought back.
async function readEditedProofs() {
  const last = store.get("lastEdit", null) ?? { at: utcText(Date.now() - ANNOUNCED_DAYS * DAY_MS), id: "0" };
  const settled = settledOf(await findProofEditsAfter(last, { settleSeconds: SETTLE_SECONDS, limit: BATCH_SIZE }));
  if (settled.length) {
    const newest = settled[settled.length - 1];
    store.set("lastEdit", { at: newest.edited_key, id: newest.id });
  } else if (store.get("lastEdit", null) === null) {
    store.set("lastEdit", last);
  }
  return settled;
}

// The rows up to the first one still too recent to read safely.
function settledOf(rows) {
  const settled = [];
  for (const row of rows) {
    if (!row.settled) break;
    settled.push(row);
  }
  return settled;
}

function forgetOld() {
  const now = Date.now();
  const posts = store.get("posts", {});
  const warned = store.get("warned", {});
  const announced = store.get("announced", {});
  const oldPosts = Object.keys(posts).filter((id) => posts[id].at < now - FOLLOW_DAYS * DAY_MS);
  // A ban leaves the late window this long after its warning, so it can't be read again.
  const oldWarned = Object.keys(warned).filter((id) => warned[id] < now - (OVERDUE_WINDOW_HOURS + 24) * HOUR_MS);
  const oldAnnounced = Object.keys(announced).filter((id) => announced[id].at < now - ANNOUNCED_DAYS * DAY_MS);
  if (oldPosts.length) {
    oldPosts.forEach((id) => delete posts[id]);
    store.set("posts", posts);
  }
  if (oldWarned.length) {
    oldWarned.forEach((id) => delete warned[id]);
    store.set("warned", warned);
  }
  if (oldAnnounced.length) {
    oldAnnounced.forEach((id) => delete announced[id]);
    store.set("announced", announced);
  }
}

function deadlineOf(createdAt) {
  return new Date(new Date(createdAt).getTime() + PROOF_DEADLINE_HOURS * HOUR_MS);
}

// A time as the site writes its own: UTC, to the second, no zone.
function utcText(ms) {
  return new Date(ms).toISOString().slice(0, 19).replace("T", " ");
}

function footerOf(punishmentId) {
  return `Hyzen Network · Punição #${punishmentId}`;
}

function idsOf(messages) {
  return messages.map((message) => [message.channelId, message.id]);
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
