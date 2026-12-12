import { ActionRowBuilder, ButtonBuilder, ButtonStyle, escapeMarkdown, StringSelectMenuBuilder } from "discord.js";
import { config } from "../config.js";
import { ANTICHEAT_STAFF, isAntiCheatPunishment } from "./anticheatPunishments.js";
import { baseEmbed } from "./embeds.js";
import { discordTimestamp, formatDuration } from "./format.js";
import { colorForLevel, levelProgressLine } from "./levelDisplay.js";
import { device, flagCodes, flagLine, input, maskedIp, place, platform } from "./connectionLabels.js";

// What /infoplayer shows: one page at a time, picked in the menu under it. Every page has the same header (name,
// online or not, skin head) and the two buttons: read again, and the same player on the site's admin.

export const PAGE_SELECT_PREFIX = "pinfo_page:";
export const REFRESH_PREFIX = "pinfo_refresh:";

export const PAGES = [
  { value: "resumo", label: "Resumo", emoji: "🗂️", description: "Conta, cargos, situação e alertas", siteTab: "geral" },
  { value: "conexoes", label: "Conexões", emoji: "📡", description: "Última entrada, aparelhos, redes e sinais", siteTab: "conexoes" },
  { value: "contas", label: "Contas ligadas", emoji: "🔗", description: "Outras contas da mesma rede ou do mesmo aparelho", siteTab: "conexoes" },
  { value: "punicoes", label: "Punições e denúncias", emoji: "🔨", description: "Histórico, punições ativas, denúncias e investigações", siteTab: "punicoes" },
  { value: "estatisticas", label: "Estatísticas", emoji: "📊", description: "BedWars, ranqueada, treinos, duelos e tempo jogado", siteTab: "geral" },
  { value: "economia", label: "Economia e loja", emoji: "💰", description: "Saldo, compras no site, cosméticos e pets", siteTab: "economia" },
  { value: "social", label: "Social", emoji: "👥", description: "Guilda, amigos, tags e beta tester", siteTab: "guilda" },
];

export const DEFAULT_PAGE = "resumo";

const BANNED_COLOR = 0xed4245;
const MAX_FIELD = 1000;
const MAX_DESCRIPTION = 3800;
const REGISTRY_START = "05/12/2026";

const GUILD_ROLES = { OWNER: "Dono", OFFICER: "Oficial", MEMBER: "Membro", RECRUIT: "Recruta" };
const INVESTIGATIONS = { FREEZE: "Congelado (freeze)", KBTEST: "Teste de knockback" };
const ACCOUNT_ACTIONS = { RESET: "Conta zerada", TRANSFER: "Conta transferida" };
const PUNISHMENT_LABELS = { BAN: "Ban", TEMPBAN: "Ban temporário", MUTE: "Mute", TEMPMUTE: "Mute temporário", KICK: "Kick", WARN: "Advertência" };

// Who punished when there's no staff member's name on the row.
function punisherWithoutName(punishment) {
  if (punishment.server === "Discord") return "Discord";
  return isAntiCheatPunishment(punishment) ? ANTICHEAT_STAFF : "Console";
}

export function pageOf(value) {
  return PAGES.find((page) => page.value === value) ?? PAGES[0];
}

// --- Small helpers

// Game texts carry § and & colour codes (Discord shows them as letters) and icons of the resource pack's font (private
// use characters Discord shows as nothing).
function clean(text) {
  return escapeMarkdown(
    String(text ?? "")
      .replace(/[§&][0-9a-fk-or]/gi, "")
      .replace(/[\uE000-\uF8FF]/g, "")
      .trim(),
  );
}

// A tag by its label, or by its key when the label is only an icon.
const tagName = (tag) => clean(tag.label) || clean(tag.key);

function fit(text, max = MAX_FIELD) {
  const value = String(text ?? "").trim() || "—";
  return value.length <= max ? value : `${value.slice(0, max - 2)}…`;
}

function lines(items, empty) {
  return items.length ? items.join("\n") : empty;
}

const number = (value) => Number(value ?? 0).toLocaleString("pt-BR");
const money = (cents) => (Number(cents ?? 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const minutes = (value) => (Number(value) > 0 ? formatDuration(Number(value) * 60000) : "0 min");
const at = (date, style = "f") => (date ? discordTimestamp(date, style) : "—");
const ratio = (a, b) => (Number(b) > 0 ? Number(a) / Number(b) : Number(a)).toFixed(2);

function punishmentLine(punishment) {
  if (!punishment) return null;
  const until = punishment.expires_at ? `até ${at(punishment.expires_at)}` : "permanente";
  return `**${PUNISHMENT_LABELS[punishment.type] ?? punishment.type}** (${until}) — ${clean(punishment.reason)}`;
}

// --- The message

// The whole reply for a page: the embed and the menu + buttons.
export function playerInfoMessage(player, page, data) {
  const current = pageOf(page);
  const embed = baseEmbed()
    .setColor(data.header.banned ? BANNED_COLOR : colorForLevel(player.level))
    .setTitle(`${current.emoji} ${clean(player.name)} — ${current.label}`)
    .setFooter({ text: `Hyzen Network • ficha do jogador #${player.id} • só você vê esta mensagem` });
  if (data.header.head) embed.setThumbnail(data.header.head);

  const status = data.header.presence
    ? `🟢 **Online** no **${clean(data.header.presence.server || "?")}**${data.header.presence.world ? ` (mundo ${clean(data.header.presence.world)})` : ""}`
    : `⚪ **Offline** — último login ${at(player.last_login, "R")}`;
  const body = BUILDERS[current.value](player, data, embed);
  embed.setDescription(fit([status, body].filter(Boolean).join("\n\n"), MAX_DESCRIPTION));

  return { embeds: [embed], components: components(player, current) };
}

function components(player, current) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`${PAGE_SELECT_PREFIX}${player.id}`)
    .setPlaceholder("Escolha o que ver")
    .addOptions(
      PAGES.map((page) => ({
        label: page.label,
        value: page.value,
        emoji: page.emoji,
        description: page.description,
        default: page.value === current.value,
      })),
    );
  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`${REFRESH_PREFIX}${current.value}:${player.id}`).setLabel("Atualizar").setEmoji("🔄").setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setURL(`${config.siteUrl}/admin/players/${player.id}?tab=${current.siteTab}`).setLabel("Abrir no site").setStyle(ButtonStyle.Link),
  );
  return [new ActionRowBuilder().addComponents(menu), buttons];
}

// --- Pages. Each fills the embed's fields and returns the text that goes under the status line.

function overview(player, { account, activity, alerts, punishments }, embed) {
  const groups = account.groups.length
    ? account.groups.map((g) => `**${clean(g.alias || g.name)}** — ${g.expires_at ? `até ${at(g.expires_at, "d")}` : "permanente"}`)
    : [`**${clean(player.group || "default")}**`];
  const activeTag = account.tags.find((tag) => tag.active);
  const situation = [
    punishmentLine(punishments.ban) ?? "✅ Sem banimento ativo",
    punishmentLine(punishments.mute) ?? "✅ Sem mute ativo",
    `⚠️ Advertências ativas: **${punishments.warnings}**`,
  ];

  embed.addFields(
    {
      name: "👤 Conta",
      value: fit(
        [
          `**IGN:** ${clean(player.name)}${account.nick ? ` · **Nick:** ${clean(account.nick)}` : ""}`,
          `**ID:** ${player.id}${player.xuid ? ` · **XUID:** ${player.xuid}` : ""}`,
          `**UUID:** \`${player.uuid}\``,
        ].join("\n"),
      ),
      inline: false,
    },
    {
      name: "💬 Discord",
      value: account.discordId ? `<@${account.discordId}>\nvinculado ${at(account.linkedAt, "R")}` : "Não vinculado",
      inline: true,
    },
    { name: "🛡️ Grupos", value: fit(groups.join("\n")), inline: true },
    {
      name: "🏷️ Tag",
      value: activeTag ? `${tagName(activeTag)}\n${account.tags.length} tag(s) no total` : `Nenhuma ativa\n${account.tags.length} tag(s) no total`,
      inline: true,
    },
    { name: "🔹 Nível", value: levelProgressLine(player.level, player.xp), inline: true },
    { name: "💰 Coins / Cash", value: `${number(player.coins)} coins\n${number(player.cash)} cash`, inline: true },
    {
      name: "⏱️ Tempo ativo",
      value: `Total: **${minutes(activity.totalMinutes)}**\n7 dias: ${minutes(activity.weekMinutes)}\n30 dias: ${minutes(activity.monthMinutes)}`,
      inline: true,
    },
    {
      name: "📅 Datas",
      value: `Primeira entrada: ${at(player.first_join, "d")}\nÚltimo login: ${at(player.last_login, "f")}`,
      inline: true,
    },
    {
      name: "📱 Último acesso",
      value: fit(
        [
          `Servidor: **${clean(player.last_server || "—")}**`,
          alerts.last
            ? clean(device(alerts.last.device_os, alerts.last.device_model))
            : `${clean(player.last_device || "—")} · ${clean(player.last_platform || "—")}`,
          alerts.last ? clean(place(alerts.last.city, alerts.last.region, alerts.last.country)) : null,
        ]
          .filter(Boolean)
          .join("\n"),
      ),
      inline: true,
    },
    { name: "⚖️ Situação", value: fit(situation.join("\n")), inline: false },
  );

  const warnings = [];
  if (punishments.ban) warnings.push("🔨 Está **banido** agora.");
  if (alerts.suspicious > 0) warnings.push(`🚩 **${alerts.suspicious}** entrada(s) com sinal de cliente modificado (veja Conexões).`);
  if (alerts.linked > 0) {
    warnings.push(
      `🔗 **${alerts.linked}** outra(s) conta(s) da mesma rede ou aparelho${alerts.linkedBanned > 0 ? `, **${alerts.linkedBanned}** banida(s)` : ""} (veja Contas ligadas).`,
    );
  }
  if (alerts.openReports > 0) warnings.push(`📣 **${alerts.openReports}** denúncia(s) aberta(s) contra ele.`);
  return `**🚨 Alertas**\n${lines(warnings, "Nenhum alerta. ✅")}`;
}

function connectionsPage(player, { connections }, embed) {
  const { summary, last } = connections;
  if (summary.total === 0 || !last) {
    return `Nenhuma entrada registrada ainda. O registro de conexões começou em ${REGISTRY_START}; aparece depois da próxima entrada dele.`;
  }
  const end = last.left_at ?? last.last_seen;
  const duration = end ? formatDuration(new Date(end) - new Date(last.joined_at)) : "—";
  const flags = flagCodes(last.flags);

  embed.addFields(
    {
      name: "🕒 Última entrada",
      value: fit(
        [
          `${at(last.joined_at, "f")} (${at(last.joined_at, "R")})`,
          last.left_at ? `Saiu ${at(last.left_at, "R")} · ficou ${duration}` : `Ainda dentro · ${duration} até agora`,
          `Servidores: ${clean(last.servers || "—")}`,
        ].join("\n"),
      ),
      inline: false,
    },
    {
      name: "📱 Aparelho",
      value: fit(
        [
          clean(device(last.device_os, last.device_model)),
          last.title_platform ? `Jogo comprado em: ${clean(platform(last.title_platform))}` : null,
          `Versão: ${clean(last.game_version || "—")} · Controle: ${input(last.input_mode)}`,
          `Idioma: ${clean(last.language || "—")}`,
        ]
          .filter(Boolean)
          .join("\n"),
      ),
      inline: true,
    },
    {
      name: "🌎 Local e rede",
      value: fit(
        [
          clean(place(last.city, last.region, last.country)),
          `IP: \`${maskedIp(last.ip)}\``,
          `Conta Xbox: ${last.xbox_authed ? "confirmada" : "**não confirmada**"}`,
          `Entrou por: ${clean(last.join_host || "—")}`,
        ].join("\n"),
      ),
      inline: true,
    },
    {
      name: "🚩 Sinais na última entrada",
      value: fit(lines(flags.map(flagLine), "Nenhum. ✅")),
      inline: false,
    },
  );

  const everFlagged = connections.flags.filter((code) => !flags.includes(code));
  if (everFlagged.length) {
    embed.addFields({ name: "🕵️ Sinais em entradas antigas", value: fit(everFlagged.map(flagLine).join("\n")), inline: false });
  }
  embed.addFields(
    {
      name: `📱 Aparelhos usados (${summary.devices})`,
      value: fit(
        lines(
          connections.devices.map(
            (d) => `${d.suspicious ? "🚩 " : ""}${clean(device(d.device_os, d.device_model))} — ${d.entries}x, ${at(d.last_seen, "R")}`,
          ),
          "—",
        ),
      ),
      inline: false,
    },
    {
      name: `🌐 Redes usadas (${summary.networks})`,
      value: fit(
        lines(
          connections.networks.map(
            (n) =>
              `\`${maskedIp(n.ip)}\` ${clean(place(n.city, n.region, n.country))} — ${n.entries}x, ${at(n.last_seen, "R")}` +
              (n.others > 0 ? ` · **+${n.others} conta(s)**` : ""),
          ),
          "—",
        ),
      ),
      inline: false,
    },
  );

  const flagged = summary.suspicious > 0 ? ` · 🚩 **${summary.suspicious}** suspeita(s)` : "";
  return (
    `**${number(summary.total)}** entradas (${number(summary.recent)} nos últimos 30 dias) · ` +
    `**${summary.networks}** rede(s) · **${summary.devices}** aparelho(s)${flagged}\n` +
    `Primeira entrada registrada: ${at(summary.first, "d")}\n` +
    "-# Os sinais são pistas, não provas: cheat injetado não deixa rastro. O IP completo fica só no site."
  );
}

function linkedPage(player, { linked }) {
  if (!linked.length) {
    return "Nenhuma outra conta entrou da mesma rede ou do mesmo aparelho. ✅";
  }
  const items = linked.map((account) => {
    const how = [account.sameDevice ? "**mesmo aparelho**" : null, account.sameNetwork ? "mesma rede" : null].filter(Boolean).join(" + ");
    return `${account.banned ? "🔨" : "•"} **${clean(account.name)}** — ${how} · ${account.entries}x · ${at(account.lastSeen, "R")}${account.banned ? " · **banido**" : ""}`;
  });
  return (
    `**${linked.length}** conta(s) ligada(s):\n${items.join("\n")}\n\n` +
    "-# Mesma rede pode ser família, escola ou Wi-Fi público. Mesmo aparelho é um sinal bem mais forte."
  );
}

function punishmentsPage(player, { discipline, punishments }, embed) {
  const c = discipline.counts;
  const totals = [
    `Bans: **${(c.BAN ?? 0) + (c.TEMPBAN ?? 0)}**`,
    `Mutes: **${(c.MUTE ?? 0) + (c.TEMPMUTE ?? 0)}**`,
    `Kicks: **${c.KICK ?? 0}**`,
    `Advertências: **${c.WARN ?? 0}** (${punishments.warnings} ativa(s))`,
  ];
  embed.addFields(
    { name: "📋 Total", value: totals.join("\n"), inline: true },
    {
      name: "⚖️ Agora",
      value: fit([punishmentLine(punishments.ban) ?? "✅ Sem ban", punishmentLine(punishments.mute) ?? "✅ Sem mute"].join("\n")),
      inline: true,
    },
    {
      name: "📣 Denúncias",
      value: fit(
        [
          `Recebidas: **${discipline.reports.received}** (${discipline.reports.open} aberta(s))`,
          `Feitas por ele: **${discipline.reports.made}**`,
          ...discipline.lastReports.map(
            (r) => `${r.resolved ? "✅" : "🕓"} ${at(r.created_at, "d")} por ${clean(r.reporter_name || "?")} — ${clean(r.reason)}`,
          ),
        ].join("\n"),
      ),
      inline: false,
    },
    {
      name: "🔍 Investigações da staff",
      value: lines(
        discipline.investigations.map((i) => `${INVESTIGATIONS[i.type] ?? clean(i.type)}: **${i.count}** (última ${at(i.last, "R")})`),
        "Nenhuma.",
      ),
      inline: false,
    },
  );

  const history = discipline.history.map((p) => {
    const by = p.staff_name ? clean(p.staff_name) : punisherWithoutName(p);
    const until = p.expires_at ? ` · até ${at(p.expires_at, "d")}` : "";
    const revoked = p.revoked_at ? ` · ~~revogado~~ por ${clean(p.revoked_by_name || "?")}` : "";
    return `\`${PUNISHMENT_LABELS[p.type] ?? p.type}\` ${at(p.created_at, "d")} por **${by}**${until}${revoked}\n  ${clean(p.reason)}`;
  });
  const title = history.length ? `**📜 Histórico (últimas ${history.length})**` : "**📜 Histórico**";
  return `${title}\n${lines(history, "Nenhuma punição registrada. ✅")}`;
}

function statsPage(player, { stats, activity }, embed) {
  embed.addFields({
    name: "🛏️ BedWars",
    value: [
      `Vitórias/Derrotas: **${number(player.wins)}** / ${number(player.losses)} (W/L ${ratio(player.wins, player.losses)})`,
      `Kills/Mortes: **${number(player.kills)}** / ${number(player.deaths)} (K/D ${ratio(player.kills, player.deaths)})`,
      `Sequência: ${player.winstreak} (melhor ${player.best_winstreak})`,
    ].join("\n"),
    inline: false,
  });
  if (stats.ranks.length) {
    embed.addFields({
      name: "🏅 Ranqueada",
      value: fit(
        stats.ranks
          .map(
            (r) =>
              `**${clean(r.minigame)}:** ${clean(r.tierName)} ${r.division ?? ""} — ${number(r.rp)} RP · ${r.wins}V/${r.losses}D` +
              (r.peak ? ` · pico ${clean(r.peak.tierName)} ${r.peak.division ?? ""}` : ""),
          )
          .join("\n"),
      ),
      inline: false,
    });
  }
  const training = stats.training;
  embed.addFields({
    name: "🎯 Treinos",
    value: training.plays
      ? `${training.trainings} treino(s) diferentes · **${number(training.plays)}** jogadas · ${number(training.completions)} concluídas\nTempo treinando: ${formatDuration(training.totalMs)}`
      : "Ainda não treinou.",
    inline: false,
  });
  if (stats.duels.length) {
    embed.addFields({
      name: "⚔️ Duelos",
      value: fit(
        stats.duels
          .map((d) => `**${clean(d.mode)}:** Elo **${d.elo}** · ${d.wins}V/${d.losses}D · ranqueada ${d.ranked_wins}V/${d.ranked_losses}D · melhor seq. ${d.best_streak}`)
          .join("\n"),
      ),
      inline: false,
    });
  }
  if (stats.ffa.length) {
    embed.addFields({
      name: "🔥 Arenas multiplayer",
      value: fit(stats.ffa.map((f) => `**${clean(f.mode)}:** ${f.kills} kills / ${f.deaths} mortes (K/D ${ratio(f.kills, f.deaths)}) · melhor seq. ${f.best_streak}`).join("\n")),
      inline: false,
    });
  }
  if (stats.parkour.completions > 0) {
    embed.addFields({ name: "🧗 Parkour", value: `${stats.parkour.completions} conclusão(ões) em ${stats.parkour.parkours} percurso(s)`, inline: true });
  }
  embed.addFields({
    name: "🖥️ Servidores (30 dias)",
    value: fit(lines(activity.servers.map((s) => `**${clean(s.server)}:** ${formatDuration(s.seconds * 1000)} em ${s.stays} acesso(s)`), "Nenhum acesso.")),
    inline: false,
  });
  return (
    `⏱️ Tempo ativo: **${minutes(activity.totalMinutes)}** no total · ${minutes(activity.weekMinutes)} em 7 dias · ` +
    `${minutes(activity.monthMinutes)} em 30 dias (${activity.activeDays} dia(s) ativo(s))`
  );
}

function purchaseState(purchase) {
  if (purchase.status === "approved") return "✅";
  if (purchase.status === "pending" && purchase.expires_at && new Date(purchase.expires_at) < new Date()) return "⌛ (Pix vencido)";
  return "🕓";
}

function economyPage(player, { economy }, embed) {
  const shop = economy.shop;
  embed.addFields(
    { name: "💰 Saldo", value: `${number(player.coins)} coins\n${number(player.cash)} cash`, inline: true },
    {
      name: "🛒 Loja do site",
      value: `**${shop.approved}** compra(s) aprovada(s)\nTotal gasto: **${money(shop.spentCents)}**${shop.pending ? `\n${shop.pending} Pix aguardando pagamento` : ""}`,
      inline: true,
    },
    { name: "🐾 Pets", value: `${economy.pets} pet(s)`, inline: true },
    {
      name: "🧾 Últimas compras",
      value: fit(
        lines(
          economy.purchases.map(
            (p) => `${purchaseState(p)} ${clean(p.package_name || p.package_id)} — ${money(p.price_cents)} · ${at(p.created_at, "d")}`,
          ),
          "Nenhuma compra no site.",
        ),
      ),
      inline: false,
    },
  );
  const spend = economy.cosmeticSpend.map((s) => `${number(s.total)} ${clean(s.currency)} em ${s.count} compra(s)`);
  const active = economy.cosmetics.active.map((c) => clean(c.label));
  embed.addFields({
    name: "✨ Cosméticos",
    value: fit(
      [
        `**${economy.cosmetics.owned}** comprado(s) ou ganho(s)${economy.cosmetics.lent ? ` · ${economy.cosmetics.lent} emprestado(s) pelo VIP/tag` : ""}`,
        spend.length ? `Gastou: ${spend.join(" · ")}` : null,
        active.length ? `Usando: ${active.join(", ")}` : null,
      ]
        .filter(Boolean)
        .join("\n"),
    ),
    inline: false,
  });
  if (economy.accountActions.length) {
    embed.addFields({
      name: "🧹 Ações na conta",
      value: fit(
        economy.accountActions
          .map((a) => `${ACCOUNT_ACTIONS[a.type] ?? clean(a.type)} ${at(a.created_at, "d")} por ${clean(a.actor || "?")}`)
          .join("\n"),
      ),
      inline: false,
    });
  }
  return null;
}

function socialPage(player, { social, account }, embed) {
  const guild = social.guild;
  embed.addFields(
    {
      name: "🏰 Guilda",
      value: guild
        ? `**${clean(guild.name)}**${guild.tag ? ` [${clean(guild.tag)}]` : ""}\n${GUILD_ROLES[guild.role] ?? clean(guild.role)} desde ${at(guild.joined_at, "d")}\nNível ${guild.level ?? 1} · ${guild.members} membro(s)`
        : "Sem guilda.",
      inline: true,
    },
    {
      name: "🧪 Beta tester",
      value: account.beta ? `Sim, desde ${at(account.beta.granted_at, "d")}${account.beta.granted_by ? `\npor ${clean(account.beta.granted_by)}` : ""}` : "Não",
      inline: true,
    },
    {
      name: `🤝 Amigos (${social.friendCount})`,
      value: fit(social.friends.length ? social.friends.map(clean).join(", ") + (social.friendCount > social.friends.length ? " …" : "") : "Nenhum."),
      inline: false,
    },
    {
      name: `🏷️ Tags (${account.tags.length})`,
      value: fit(account.tags.length ? account.tags.map((t) => (t.active ? `**${tagName(t)}** (ativa)` : tagName(t))).join(", ") : "Nenhuma."),
      inline: false,
    },
  );
  if (account.display && (account.display.prefix || account.display.suffix)) {
    embed.addFields({ name: "🎨 Prefixo / sufixo", value: `${clean(account.display.prefix) || "—"} / ${clean(account.display.suffix) || "—"}`, inline: false });
  }
  return null;
}

const BUILDERS = {
  resumo: overview,
  conexoes: connectionsPage,
  contas: linkedPage,
  punicoes: punishmentsPage,
  estatisticas: statsPage,
  economia: economyPage,
  social: socialPage,
};
