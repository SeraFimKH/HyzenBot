import { baseEmbed } from "../utils/embeds.js";
import { markReplied, unansweredReplies } from "../database/clanBotRequests.js";
import { guildPageUrl, guildTitle } from "./guildView.js";
import { sendDirect } from "./directMessage.js";

// A guild asks the staff for the Hyzen Clan bot on its page (HyzenWeb GuildBotRequestController); when the staff
// approves, denies or takes the approval back (admin → Guildas), whoever asked hears it in private, from the Hyzen
// Network bot (or the Hyzen Clan bot). Told once: someone without a linked Discord, or who doesn't take private
// messages, just sees it on the guild's page.

const TICK_MS = 30_000;
const OK_COLOR = 0x57f287;
const NO_COLOR = 0xed4245;

export function startBotRequestReplies(clients) {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await replyAll(clients);
    } catch (err) {
      console.error("[clan] Falha ao responder os pedidos do bot:", err.message);
    } finally {
      busy = false;
    }
  };
  setTimeout(tick, 15_000);
  setInterval(tick, TICK_MS);
}

async function replyAll(clients) {
  if (!clients.some((client) => client?.isReady())) return;
  for (const reply of await unansweredReplies()) {
    if (reply.discord_id) {
      const sent = await sendDirect(clients, reply.discord_id, { embeds: [replyEmbed(reply)] });
      if (!sent) console.log(`[clan] Resposta do pedido #${reply.id} não chegou no privado (fica só no site).`);
    }
    await markReplied(reply.id);
  }
}

function replyEmbed(reply) {
  const guild = { id: reply.guild_id, name: reply.name, tag: reply.tag };
  const title = guildTitle(guild);
  const page = guildPageUrl(guild);
  const reason = reply.review_note ? `\n\n**Motivo:** ${reply.review_note}` : "";

  if (reply.status === "approved") {
    return baseEmbed("Hyzen Network")
      .setColor(OK_COLOR)
      .setTitle("Bot Hyzen Clan aprovado")
      .setDescription(
        `A equipe aprovou o bot **Hyzen Clan** para a guilda **${title}**.\n\nColoque o bot no Discord da guilda pela página dela: ${page}\nDepois, escolha o canal de avisos com **/avisos**.`,
      );
  }
  if (reply.status === "revoked") {
    return baseEmbed("Hyzen Network")
      .setColor(NO_COLOR)
      .setTitle("Aprovação do bot Hyzen Clan retirada")
      .setDescription(
        `A equipe tirou a aprovação do bot **Hyzen Clan** da guilda **${title}**. O bot sai do Discord da guilda.${reason}\n\nPara ter o bot de novo, peça outra vez pela página da guilda: ${page}`,
      );
  }
  return baseEmbed("Hyzen Network")
    .setColor(NO_COLOR)
    .setTitle("Pedido do bot Hyzen Clan recusado")
    .setDescription(
      `A equipe recusou o pedido do bot **Hyzen Clan** para a guilda **${title}**.${reason}\n\nDá para pedir de novo pela página da guilda: ${page}`,
    );
}
