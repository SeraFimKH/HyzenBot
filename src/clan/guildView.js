import { ActionRowBuilder, ButtonBuilder, ButtonStyle, escapeMarkdown } from "discord.js";
import { baseEmbed } from "../utils/embeds.js";
import { config } from "../config.js";

// How the Hyzen Clan bot shows a guild: the same facts as its page on the site, the members by role (highest first, the
// way the game ranks them) with who is online, and a button to the page.

const ROLES = [
  ["OWNER", "👑 Dono"],
  ["LEADER", "Líderes"],
  ["OFFICER", "Adms"],
  ["MEMBER", "Membros"],
  ["RECRUIT", "Recrutas"],
];
const FIELD_MAX = 1024;

// Names and tags as players read them: older guilds may still carry § colour codes.
export function plain(text) {
  return String(text ?? "").replace(/§./g, "").trim();
}

export function guildTitle(guild) {
  return `[${plain(guild.tag)}] ${plain(guild.name)}`;
}

export function guildPageUrl(guild) {
  return `${config.siteUrl}/guildas/${guild.id}`;
}

export function guildButtons(guild) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Página da guilda").setURL(guildPageUrl(guild)),
  );
}

export function guildEmbed(guild, members, onlineIds) {
  const createdAt = Math.floor(new Date(guild.created_at).getTime() / 1000);
  const embed = baseEmbed("Hyzen Clan")
    .setTitle(guildTitle(guild))
    .setURL(guildPageUrl(guild))
    .setDescription(guild.description ? escapeMarkdown(plain(guild.description)) : "Sem descrição.")
    .addFields(
      { name: "Nível", value: `${guild.level}`, inline: true },
      { name: "Membros", value: `${guild.member_count}/${config.clan.memberLimit}`, inline: true },
      { name: "Online agora", value: `${onlineIds.size}`, inline: true },
      { name: "Dono", value: escapeMarkdown(guild.owner_display_name || guild.owner_name || "—"), inline: true },
      { name: "Entrada", value: guild.is_public ? "Pública" : "Só com convite", inline: true },
      { name: "Criada em", value: Number.isFinite(createdAt) ? `<t:${createdAt}:D>` : "—", inline: true },
    );
  for (const [role, label] of ROLES) {
    const people = members.filter((member) => member.role === role);
    if (people.length) {
      embed.addFields({ name: `${label} (${people.length})`, value: nameList(people, onlineIds) });
    }
  }
  return embed;
}

// One per line, 🟢 when online, cut to fit Discord's field size.
function nameList(people, onlineIds) {
  let text = "";
  for (let index = 0; index < people.length; index++) {
    const person = people[index];
    const line = `${onlineIds.has(person.player_id) ? "🟢" : "⚪"} ${escapeMarkdown(person.display_name || person.name)}`;
    const rest = `\n… e mais ${people.length - index}`;
    if ((text ? text.length + 1 : 0) + line.length + rest.length > FIELD_MAX) {
      return text + rest;
    }
    text += (text ? "\n" : "") + line;
  }
  return text;
}
