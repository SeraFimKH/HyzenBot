import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, escapeMarkdown } from "discord.js";
import { config } from "../config.js";
import { findSuspectJoins, latestConnectionId } from "../database/suspectJoins.js";
import { JsonStore } from "../database/jsonStore.js";
import { device, flagCodes, flagLine, input, isSuspicious, place } from "../utils/connectionLabels.js";
import { discordTimestamp } from "../utils/format.js";
import { broadcastLog, logChannelIds } from "../utils/staffLog.js";

// "Suspeito entrou": each time a player the staff marked as a suspect on the site enters the network, a message in the
// suspectJoinLog channel (/config canal or /painel → Moderação) with why they were marked, who marked them, the device
// they came in on and a button to their page on the site. The same sweep as the other feeds: new rows by id, every few
// seconds. A player reconnecting over and over is said once per REPEAT_GAP_MS.

const CHANNEL = "suspectJoinLog";
const SWEEP_INTERVAL_MS = 15_000;
// Entries older than this when read (the bot was off) are not announced.
const STALE_MINUTES = 30;
const REPEAT_GAP_MS = 5 * 60_000;
// How many connection ids one sweep moves past at most, so a long pause catches up in steps.
const MAX_STEP = 5000;

// lastId: the connections' id watermark. announced: player id → when their last entry was said (ms).
const store = new JsonStore("suspectJoinFeed.json", { lastId: null, announced: {} });
let sweeping = false;

export function startSuspectJoinFeed(client) {
  setInterval(() => {
    if (sweeping || !client.isReady()) return;
    sweeping = true;
    sweep(client)
      .catch((err) => console.error("[suspectJoinFeed] sweep failed", err.message))
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}

async function sweep(client) {
  const latest = await latestConnectionId();
  const lastId = store.get("lastId", null);
  // First run ever: from now on, not the whole history.
  if (lastId === null || BigInt(latest) < BigInt(lastId)) {
    store.set("lastId", latest);
    return;
  }
  if (latest === lastId) return;
  // No channel anywhere: the entries wait, so a channel set now still gets the suspect who just came in.
  if (!logChannelIds(client, CHANNEL).length) return;

  const upto = BigInt(latest) - BigInt(lastId) > BigInt(MAX_STEP) ? (BigInt(lastId) + BigInt(MAX_STEP)).toString() : latest;
  const joins = await findSuspectJoins(lastId, upto, STALE_MINUTES);
  const announced = pruned(store.get("announced", {}));
  for (const join of joins) {
    if (join.stale) continue;
    const last = announced[join.player_id] ?? 0;
    if (Date.now() - last < REPEAT_GAP_MS) continue;
    await broadcastLog(client, CHANNEL, joinMessage(join));
    announced[join.player_id] = Date.now();
  }
  store.set("announced", announced);
  store.set("lastId", upto);
}

// Drops the players whose last message is past the repeat gap: nothing to hold back for them any more.
function pruned(announced) {
  const kept = {};
  for (const [playerId, at] of Object.entries(announced)) {
    if (Date.now() - at < REPEAT_GAP_MS) kept[playerId] = at;
  }
  return kept;
}

function joinMessage(join) {
  const name = escapeMarkdown(join.name);
  const embed = new EmbedBuilder()
    .setColor(0xed4245)
    .setTitle(`🚨 Suspeito entrou · ${join.name}`)
    .setDescription(`**${name}** acabou de entrar no servidor.`)
    .addFields(
      { name: "Motivo", value: fieldText(escapeMarkdown(join.reason)) },
      {
        name: "Marcado por",
        value: `${join.marked_by_name ? escapeMarkdown(join.marked_by_name) : "equipe"} · ${discordTimestamp(join.marked_at, "R")}`,
        inline: true,
      },
      { name: "Entrou", value: discordTimestamp(join.joined_at, "R"), inline: true },
      { name: "Aparelho", value: deviceText(join) },
    )
    .setFooter({ text: "Hyzen Network · Suspeitos" })
    .setTimestamp(new Date(join.joined_at));
  const codes = flagCodes(join.flags);
  if (codes.length) {
    embed.addFields({
      name: codes.some(isSuspicious) ? "Sinais de cliente modificado" : "Sinais",
      value: codes.map(flagLine).join("\n").slice(0, 1024),
    });
  }

  const site = new ButtonBuilder()
    .setStyle(ButtonStyle.Link)
    .setLabel("Ver no site")
    .setURL(`${config.siteUrl}/admin/players/${join.player_id}`);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(site)], allowedMentions: { parse: [] } };
}

// "Android · SAMSUNG SM-A515F · Toque · versão 1.26.60 · Sinop, Mato Grosso, Brasil".
function deviceText(join) {
  const parts = [device(join.device_os, join.device_model)];
  if (join.input_mode) parts.push(input(join.input_mode));
  if (join.game_version) parts.push(`versão ${join.game_version}`);
  if (join.city || join.region || join.country) parts.push(place(join.city, join.region, join.country));
  return escapeMarkdown(parts.join(" · ")).slice(0, 1024);
}

// The site keeps a reason to 1024 characters, what a field holds; the escaping can push it past that.
function fieldText(text) {
  // A cut right after an escaping backslash would leave it hanging before the "…".
  return text.length > 1024 ? `${text.slice(0, 1023).replace(/\\+$/, "")}…` : text;
}
