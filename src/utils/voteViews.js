import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from "discord.js";
import { findLinkByDiscordId } from "../database/auth.js";
import { skinHeadUrl } from "../database/playerSkins.js";
import { VoteTablesMissingError, topVotersOfMonth, voteLink, voteRewards, votesThisMonth } from "../database/votes.js";
import { baseEmbed } from "./embeds.js";

// What /votar and the vote panel show: how to vote, what a vote gives right now (the list the staff set in game),
// this month's top voters, and the member's own votes when they linked their account. The "Votar" button is a plain
// link to vote.hyzen.com.br; "Recompensas e top" (on the fixed panel) answers only to whoever clicked it.

export const INFO_BUTTON_ID = "votos:info";

const MEDALS = ["🥇", "🥈", "🥉"];
const TOP_SIZE = 5;

function voteButton(link) {
  return new ButtonBuilder().setLabel("Votar no Hyzen").setEmoji("🗳️").setStyle(ButtonStyle.Link).setURL(link);
}

// The fixed panel a staff member posts with /painel-votos.
export async function buildVotePanelMessage() {
  const link = await voteLink();
  const embed = baseEmbed()
    .setTitle("🗳️ Vote no Hyzen e ganhe recompensas")
    .setDescription(
      [
        "Todo dia você pode votar no servidor e ganhar recompensas no jogo.",
        "",
        "**1.** Clique em **Votar no Hyzen** e vote com o **mesmo nome que você usa no jogo**.",
        "**2.** Entre no **Lobby**: a recompensa chega sozinha (ou digite `/votar`).",
        "",
        `Link: **${link.replace(/^https?:\/\//i, "")}**`,
      ].join("\n"),
    );
  return {
    embeds: [embed],
    components: [
      new ActionRowBuilder().addComponents(
        voteButton(link),
        new ButtonBuilder().setCustomId(INFO_BUTTON_ID).setLabel("Recompensas e top do mês").setEmoji("🏆").setStyle(ButtonStyle.Secondary),
      ),
    ],
  };
}

// /votar and the panel's info button: always read fresh.
export async function buildVoteInfoMessage(discordId) {
  const link = await voteLink();
  const embed = baseEmbed().setTitle("🗳️ Votar no Hyzen");
  try {
    const [rewards, top, account] = await Promise.all([voteRewards(), topVotersOfMonth(TOP_SIZE), findLinkByDiscordId(discordId)]);
    embed.setDescription(
      [
        "Vote todo dia com o **mesmo nome do jogo** e entre no **Lobby**: a recompensa chega sozinha (ou digite `/votar`).",
        "",
        "**O que cada voto dá:**",
        rewards.length ? rewards.map((reward) => `• ${describe(reward)}`).join("\n") : "Nada configurado ainda.",
      ].join("\n"),
    );
    embed.addFields({
      name: "Quem mais votou este mês",
      value: top.length
        ? top.map((row, index) => `${MEDALS[index] ?? `**${index + 1}.**`} **${escape(row.name)}** — ${plural(row.votes)}`).join("\n")
        : "Ninguém votou este mês ainda. Seja o primeiro!",
    });
    if (account) {
      embed.addFields({ name: "Você", value: `${plural(await votesThisMonth(account.player_id))} este mês` });
    }
    const leaderHead = top[0] ? await skinHeadUrl(top[0].id, top[0].name).catch(() => null) : null;
    if (leaderHead) embed.setThumbnail(leaderHead);
  } catch (err) {
    if (!(err instanceof VoteTablesMissingError)) throw err;
    embed.setDescription("Vote todo dia com o **mesmo nome do jogo** e pegue a recompensa no **Lobby** com `/votar`.");
  }
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(voteButton(link))] };
}

function describe(reward) {
  const name = clean(reward.name || reward.item || reward.command);
  const text = {
    COINS: `**${reward.amount}** coins`,
    CASH: `**${reward.amount}** cash`,
    TAG: `Tag **${name}**`,
    COSMETICO: `Cosmético **${name}**`,
    PET: `Pet **${name}**`,
    COMANDO: reward.name ? `**${clean(reward.name)}**` : "Um presente",
  }[reward.type] ?? "Um presente";
  return reward.chance < 100 ? `${text} (${reward.chance}% de chance)` : text;
}

function plural(votes) {
  return votes === 1 ? "1 voto" : `${votes} votos`;
}

// Game colors (§a, &b) out, Discord markdown escaped.
function clean(text) {
  return escape(String(text).replace(/[§&][0-9a-fk-or]/gi, ""));
}

function escape(text) {
  return text.replace(/([*_~`|\\>])/g, "\\$1");
}
