import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from "discord.js";
import { config } from "../config.js";
import { attacksAfter, attacksByIds, latestAttackId } from "../database/machineAttacks.js";
import { JsonStore } from "../database/jsonStore.js";
import { discordTimestamp } from "../utils/format.js";
import { broadcastLog, logChannelIds } from "../utils/staffLog.js";

// "Ataques (DDoS)": each attack hyzen-machine-agent sees on the machine (admin → Máquina e ataques on the site) becomes
// one message in the ddosLog channel (/config canal or /painel → Moderação) as soon as it starts. The message is edited
// with the new peaks while the attack lasts (at most every REFRESH_MS) and once more with the summary when it ends.
// The addresses never come here: they are on the site, for the staff allowed to see them.

const CHANNEL = "ddosLog";
const SWEEP_INTERVAL_MS = 15_000;
const REFRESH_MS = 60_000;
// An attack that started longer ago than this when first read (the bot was off) is not announced.
const STALE_MINUTES = 30;

const KINDS = {
  site: "Site",
  jogo: "Servidores do jogo",
  syn: "Conexões (SYN)",
  banda: "Banda da rede",
};

// lastId: the attacks' id watermark. following: attack id → { messages: [[channelId, messageId]], editedAt }.
const store = new JsonStore("machineAttackFeed.json", { lastId: null, following: {} });
let sweeping = false;

export function startMachineAttackFeed(client) {
  setInterval(() => {
    if (sweeping || !client.isReady()) return;
    sweeping = true;
    sweep(client)
      .catch((err) => console.error("[machineAttackFeed] sweep failed", err.message))
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}

async function sweep(client) {
  const following = store.get("following", {});
  const lastId = store.get("lastId", null);
  const latest = await latestAttackId();
  // First run ever: from now on, not the whole history.
  if (lastId === null || BigInt(latest) < BigInt(lastId)) {
    store.set("lastId", latest);
    return;
  }
  // No channel anywhere: new attacks wait, so a channel set now still gets the attack going on.
  if (!logChannelIds(client, CHANNEL).length) return;

  let watermark = lastId;
  for (const attack of await attacksAfter(lastId, STALE_MINUTES)) {
    watermark = attack.id;
    if (attack.stale) continue;
    const posted = await broadcastLog(client, CHANNEL, attackMessage(attack));
    if (posted.length && !attack.ended_ms) {
      following[attack.id] = { messages: posted.map((m) => [m.channelId, m.id]), editedAt: Date.now() };
    }
  }

  for (const attack of await attacksByIds(Object.keys(following))) {
    const entry = following[attack.id];
    const ended = Boolean(attack.ended_ms);
    if (!ended && Date.now() - entry.editedAt < REFRESH_MS) continue;
    const payload = attackMessage(attack);
    for (const [channelId, messageId] of entry.messages) {
      const message = await fetchMessage(client, channelId, messageId);
      if (message) await editMessage(message, payload);
    }
    entry.editedAt = Date.now();
    if (ended) delete following[attack.id];
  }
  // A row that is gone (the site cleaned it) is no longer followed.
  const alive = new Set((await attacksByIds(Object.keys(following))).map((a) => a.id));
  for (const id of Object.keys(following)) if (!alive.has(id)) delete following[id];

  store.set("following", following);
  store.set("lastId", watermark);
}

function attackMessage(attack) {
  const ended = Boolean(attack.ended_ms);
  const started = Number(attack.started_ms);
  const kinds = (attack.kinds ?? []).map((k) => KINDS[k] ?? k).join(", ") || "tráfego fora do normal";
  const embed = new EmbedBuilder()
    .setColor(ended ? 0x57f287 : 0xed4245)
    .setTitle(ended ? "✅ Ataque terminou" : "🚨 Ataque DDoS na máquina")
    .setDescription(
      ended
        ? `O ataque de ${discordTimestamp(started, "t")} acabou depois de **${duration(Number(attack.ended_ms) - started)}**.`
        : `Começou ${discordTimestamp(started, "R")}. A proteção está barrando e banindo os endereços que passam do limite.`,
    )
    .addFields(
      { name: "Tipo", value: kinds },
      { name: "Pico no site", value: `${count(attack.peak_http_rps)} pedidos/s (${count(attack.peak_blocked_ps)}/s barrados)`, inline: true },
      { name: "Pico no jogo", value: `${count(attack.peak_game_pps)} pacotes/s`, inline: true },
      { name: "Pico de rede", value: `${count(attack.peak_rx_mbps)} Mbps · ${count(attack.peak_rx_pps)} pacotes/s`, inline: true },
      { name: "Pedidos ao site", value: count(attack.requests), inline: true },
      { name: "Endereços", value: count(attack.unique_ips), inline: true },
      { name: "Banidos", value: count(attack.banned), inline: true },
      { name: "CPU no pico", value: `${count(attack.peak_cpu)}%`, inline: true },
    )
    .setFooter({ text: "Hyzen Network · Máquina e ataques" })
    .setTimestamp(new Date(ended ? Number(attack.ended_ms) : started));
  const site = new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Ver no site").setURL(`${config.siteUrl}/admin/maquina`);
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(site)], allowedMentions: { parse: [] } };
}

function count(value) {
  return Math.round(Number(value) || 0).toLocaleString("pt-BR");
}

function duration(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  return `${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min`;
}

async function editMessage(message, payload) {
  try {
    await message.edit(payload);
  } catch (err) {
    console.error(`[machineAttackFeed] could not edit message ${message.id}`, err.message);
  }
}

async function fetchMessage(client, channelId, messageId) {
  try {
    const channel = await client.channels.fetch(channelId);
    return await channel.messages.fetch(messageId);
  } catch (err) {
    // Deleted by someone, or the bot lost access to the channel: the attack goes on without that message.
    console.error(`[machineAttackFeed] could not fetch message ${messageId}`, err.message);
    return null;
  }
}
