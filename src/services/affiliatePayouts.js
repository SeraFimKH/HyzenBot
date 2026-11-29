import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { config } from "../config.js";
import { findDiscordIdByPlayerId } from "../database/auth.js";
import { findPayoutsToDeliver, markPayoutDelivery } from "../database/affiliates.js";
import { JsonStore } from "../database/jsonStore.js";
import { brl, clip, payoutNumber } from "../utils/affiliateFormat.js";
import { baseEmbed } from "../utils/embeds.js";
import { discordTimestamp } from "../utils/format.js";

// The affiliates' payments, sent to them on Discord with the Pix receipt. The site (admin → Afiliados → the affiliate →
// Pagamentos) marks a payment it wants delivered — discord_status 'pending', with the time it asked — when the staff
// records it with the receipt, attaches a receipt later, or clicks "Mandar de novo". This looks every few seconds,
// sends a private message with the payment and the receipt file (downloaded from the site by its token), and writes back
// how it went: sent, no_link (they never ran /verificar) or failed (private messages closed, say). A local note of what
// went out (id and the time it was asked) keeps a payment from going twice even if that write fails.

const SWEEP_INTERVAL_MS = 15_000;
const BATCH_SIZE = 10;
const KEEP_SENT = 500;
// Under Discord's 10 MB for a bot's upload (the site takes up to 8 MB).
const RECEIPT_MAX_BYTES = 9 * 1024 * 1024;
const EXTENSIONS = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const CANNOT_DM = 50007;

const store = new JsonStore("affiliatePayouts.json", { sent: [] });
let sweeping = false;
let lastError = null;

export function startAffiliatePayouts(client) {
  setInterval(() => {
    if (sweeping || !client.isReady()) return;
    sweeping = true;
    sweep(client)
      .then(() => {
        lastError = null;
      })
      .catch((err) => {
        // The site not migrated yet says the same thing every sweep: once is enough.
        if (err.message !== lastError) console.error("[affiliatePayouts] sweep failed", err.message);
        lastError = err.message;
      })
      .finally(() => {
        sweeping = false;
      });
  }, SWEEP_INTERVAL_MS);
}

async function sweep(client) {
  for (const row of await findPayoutsToDeliver(BATCH_SIZE)) {
    const key = `${row.id}:${row.requested_key}`;
    if (store.get("sent", []).includes(key)) {
      // It went out before; only writing that back failed.
      await markPayoutDelivery(row.id, row.requested_key, "sent");
      continue;
    }
    const [status, error] = await deliver(client, row);
    if (status === "sent") remember(key);
    await markPayoutDelivery(row.id, row.requested_key, status, error);
  }
}

async function deliver(client, row) {
  const discordId = await findDiscordIdByPlayerId(row.player_id);
  if (!discordId) return ["no_link", "Não vinculou o Discord (/verificar)"];
  const user = await client.users.fetch(discordId).catch(() => null);
  if (!user) return ["failed", "Conta do Discord não encontrada"];

  const embed = paymentEmbed(row);
  const files = [];
  const receipt = await downloadReceipt(row);
  if (receipt) {
    files.push(new AttachmentBuilder(receipt.buffer, { name: receipt.name }));
    if (receipt.image) embed.setImage(`attachment://${receipt.name}`);
  }

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Abrir meu painel de afiliado").setURL(`${config.siteUrl}/painel?aba=afiliado`),
  );
  // The file couldn't come along: the link to it, then.
  if (!receipt && row.receipt_token) {
    buttons.addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Ver comprovante").setURL(`${config.siteUrl}/afiliados/comprovante/${row.receipt_token}`),
    );
  }

  try {
    await user.send({ embeds: [embed], files, components: [buttons] });
    return ["sent", null];
  } catch (err) {
    const reason = err.code === CANNOT_DM ? "Mensagens privadas fechadas para o bot" : `Discord: ${err.message}`;
    console.error(`[affiliatePayouts] could not DM payment ${row.id} to ${discordId}`, err.message);
    return ["failed", clip(reason, 180)];
  }
}

function paymentEmbed(row) {
  const embed = baseEmbed()
    .setColor(0x57f287)
    .setTitle("💸 Você recebeu um pagamento de afiliado")
    .setDescription(`A equipe da Hyzen Network mandou **${brl(row.amount_cents)}** por Pix para você. O comprovante está aqui e no seu painel do site.`)
    .addFields(
      { name: "Valor", value: brl(row.amount_cents), inline: true },
      { name: "Pix feito em", value: discordTimestamp(Number(row.paid_epoch) * 1000, "f"), inline: true },
      { name: "Pagamento", value: `\`${payoutNumber(row.id)}\``, inline: true },
    );
  if (row.withdrawal_id) embed.addFields({ name: "Pedido de saque", value: `#${row.withdrawal_id}`, inline: true });
  if (row.pix_key) embed.addFields({ name: "Chave Pix", value: `\`${clip(row.pix_key, 140)}\``, inline: true });
  if (row.pix_name) embed.addFields({ name: "Titular", value: clip(row.pix_name, 120), inline: true });
  if (row.pix_txid) embed.addFields({ name: "ID da transação", value: `\`${clip(row.pix_txid, 64)}\`` });
  // The staff's own words; "Saque #12" is what the site fills in by itself.
  if (row.note && !/^Saque #\d+$/.test(row.note)) embed.addFields({ name: "Mensagem da equipe", value: clip(row.note, 1000) });
  return embed;
}

async function downloadReceipt(row) {
  const extension = EXTENSIONS[row.receipt_mime];
  if (!row.receipt_token || !extension) return null;
  try {
    const response = await fetch(`${config.siteUrl}/afiliados/comprovante/${row.receipt_token}`, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) {
      console.error(`[affiliatePayouts] receipt of payment ${row.id}: HTTP ${response.status}`);
      return null;
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length || buffer.length > RECEIPT_MAX_BYTES) return null;
    return { buffer, name: `comprovante-${payoutNumber(row.id)}.${extension}`, image: row.receipt_mime.startsWith("image/") };
  } catch (err) {
    console.error(`[affiliatePayouts] receipt of payment ${row.id}`, err.message);
    return null;
  }
}

function remember(key) {
  const sent = store.get("sent", []);
  sent.push(key);
  store.set("sent", sent.slice(-KEEP_SENT));
}
