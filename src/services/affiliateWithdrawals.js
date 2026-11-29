import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from "discord.js";
import { config } from "../config.js";
import { findDiscordIdByPlayerId } from "../database/auth.js";
import { findHandledWithdrawals, findPendingWithdrawals, findWithdrawalsAfter, latestWithdrawalId } from "../database/affiliates.js";
import { JsonStore } from "../database/jsonStore.js";
import { brl, clip, escapeMarkdown, payoutNumber } from "../utils/affiliateFormat.js";
import { baseEmbed } from "../utils/embeds.js";
import { discordTimestamp } from "../utils/format.js";
import { broadcastLog } from "../utils/staffLog.js";

// The affiliates asking to be paid (the site's /painel → Afiliado → Solicitar saque), posted to the payment log channel
// (/config canal → Logs de Pagamento, or /painel): who asked, how much and by when the Pix is due, with a button to pay
// it on the site (where the staff records it with the receipt). Once the staff pays or cancels it, the post is marked and
// loses the button. Same sweep as the report feed: new rows by id, every few seconds; the first run ever posts the
// requests still waiting.

const CHANNEL = "paymentLog";
const SWEEP_INTERVAL_MS = 20_000;
const BATCH_SIZE = 25;
// How long a post is kept to be marked as paid or cancelled.
const TRACK_DAYS = 30;

const WAITING_COLOR = 0xf0a020;
const OUTCOMES = {
  paid: { color: 0x57f287, title: "✅", label: "Pago" },
  cancelled: { color: 0x99aab5, title: "❌", label: "Cancelado" },
};

// lastId: the id watermark (null before the first sweep). posted: request id → { at, messages: [[channelId, messageId]] }.
const store = new JsonStore("affiliateWithdrawals.json", { lastId: null, posted: {} });
let sweeping = false;
let lastError = null;

export function startAffiliateWithdrawals(client) {
  setInterval(() => {
    if (sweeping || !client.isReady()) return;
    sweeping = true;
    sweep(client)
      .then(() => {
        lastError = null;
      })
      .catch((err) => {
        // The site not migrated yet says the same thing every sweep: once is enough.
        if (err.message !== lastError) console.error("[affiliateWithdrawals] sweep failed", err.message);
        lastError = err.message;
      })
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}

async function sweep(client) {
  await announceNew(client);
  await markHandled(client);
}

async function announceNew(client) {
  const lastId = store.get("lastId", null);
  if (lastId === null) {
    const latest = await latestWithdrawalId();
    for (const row of await findPendingWithdrawals()) {
      await safely(`request #${row.id}`, () => announce(client, row));
    }
    store.set("lastId", latest);
    return;
  }
  for (const row of await findWithdrawalsAfter(lastId, BATCH_SIZE)) {
    // The watermark moves before posting, like the other feeds: a failed post isn't repeated forever.
    store.set("lastId", row.id);
    if (row.status !== "pending") continue;
    await safely(`request #${row.id}`, () => announce(client, row));
  }
}

async function announce(client, row) {
  const due = Number(row.due_epoch) * 1000;
  const discordId = await findDiscordIdByPlayerId(row.player_id);
  const who = `**${escapeMarkdown(row.player_name)}**${discordId ? `\n<@${discordId}>` : "\n*Discord não vinculado*"}`;

  const embed = baseEmbed()
    .setColor(WAITING_COLOR)
    .setTitle("💰 Pedido de saque de afiliado")
    .setDescription(`**${escapeMarkdown(row.player_name)}** pediu o saque de **${brl(row.amount_cents)}** de comissão. Mande o Pix e registre no site com o comprovante.`)
    .addFields(
      { name: "Afiliado", value: who, inline: true },
      { name: "Valor", value: brl(row.amount_cents), inline: true },
      { name: "Pagar até", value: `${discordTimestamp(due, "f")}\n${discordTimestamp(due, "R")}`, inline: true },
    )
    .setFooter({ text: `Pedido de saque #${row.id} · Hyzen Network` });
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Pagar no painel").setURL(`${config.siteUrl}/admin/afiliados/${row.affiliate_id}#pagar`),
  );

  const messages = await broadcastLog(client, CHANNEL, { embeds: [embed], components: [buttons] });
  if (messages.length) {
    const posted = store.get("posted", {});
    posted[row.id] = { at: Date.now(), messages: messages.map((m) => [m.channelId, m.id]) };
    store.set("posted", posted);
  }
}

// The posts whose request the staff handled since: marked paid (with the payment's number) or cancelled (with the
// reason), and no longer followed.
async function markHandled(client) {
  const posted = store.get("posted", {});
  const ids = Object.keys(posted);
  if (!ids.length) return;

  for (const row of await findHandledWithdrawals(ids)) {
    const outcome = OUTCOMES[row.status] ?? OUTCOMES.cancelled;
    const staff = row.staff_name ? escapeMarkdown(row.staff_name) : "alguém da equipe";
    let text = `**${outcome.label}** por ${staff}`;
    if (row.status === "paid" && row.payout_id) {
      text += ` · \`${payoutNumber(row.payout_id)}\``;
      if (row.paid_epoch) text += `\nPix feito ${discordTimestamp(Number(row.paid_epoch) * 1000, "f")}, comprovante enviado ao afiliado`;
    } else if (row.reason) {
      text += `\n> ${clip(row.reason, 300)}`;
    }
    await safely(`mark #${row.id}`, async () => {
      for (const [channelId, messageId] of posted[row.id].messages) {
        await markMessage(client, channelId, messageId, outcome, text);
      }
    });
    delete posted[row.id];
  }

  const oldest = Date.now() - TRACK_DAYS * 24 * 60 * 60 * 1000;
  for (const id of Object.keys(posted)) {
    if (posted[id].at < oldest) delete posted[id];
  }
  store.set("posted", posted);
}

async function markMessage(client, channelId, messageId, outcome, text) {
  try {
    const channel = await client.channels.fetch(channelId);
    const message = await channel.messages.fetch(messageId);
    const original = message.embeds[0];
    if (!original) return;
    const embed = EmbedBuilder.from(original)
      .setColor(outcome.color)
      .setTitle(`${outcome.title} ${original.title.replace(/^💰\s*/, "")}`)
      .addFields({ name: "Situação", value: clip(text, 1024) });
    await message.edit({ embeds: [embed], components: [] });
  } catch (err) {
    // Deleted by someone, or the bot lost access to the channel: nothing to mark.
    console.error(`[affiliateWithdrawals] could not mark message ${messageId}`, err.message);
  }
}

async function safely(label, handle) {
  try {
    await handle();
  } catch (err) {
    console.error(`[affiliateWithdrawals] failed on ${label}`, err.message);
  }
}
