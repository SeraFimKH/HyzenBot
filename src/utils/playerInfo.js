import { findActiveBan, findActiveMute, countActiveWarnings } from "../database/punishments.js";
import { getPresence } from "../database/redis.js";
import { skinHeadUrl } from "../database/playerSkins.js";
import {
  findAccount,
  findActivity,
  findAlerts,
  findConnections,
  findDiscipline,
  findEconomy,
  findGameStats,
  findLinkedAccounts,
  findSocial,
} from "../database/playerInfo.js";
import { pageOf, playerInfoMessage } from "./playerInfoViews.js";

// Reads what one page of /infoplayer needs (and only that) and builds the reply.
export async function playerInfoReply(player, page) {
  const current = pageOf(page);
  const [presence, ban, head, data] = await Promise.all([
    getPresence(player.id),
    findActiveBan(player.id),
    skinHeadUrl(player.id, player.name).catch(() => null),
    LOADERS[current.value](player),
  ]);
  return playerInfoMessage(player, current.value, { ...data, header: { presence, banned: Boolean(ban), head } });
}

async function punishmentsNow(player) {
  const [ban, mute, warnings] = await Promise.all([findActiveBan(player.id), findActiveMute(player.id), countActiveWarnings(player.id)]);
  return { ban, mute, warnings };
}

const LOADERS = {
  resumo: async (player) => {
    const [account, activity, alerts, punishments] = await Promise.all([
      findAccount(player),
      findActivity(player.id),
      findAlerts(player),
      punishmentsNow(player),
    ]);
    return { account, activity, alerts, punishments };
  },
  conexoes: async (player) => ({ connections: await findConnections(player) }),
  contas: async (player) => ({ linked: await findLinkedAccounts(player) }),
  punicoes: async (player) => {
    const [discipline, punishments] = await Promise.all([findDiscipline(player.id), punishmentsNow(player)]);
    return { discipline, punishments };
  },
  estatisticas: async (player) => {
    const [stats, activity] = await Promise.all([findGameStats(player.id), findActivity(player.id)]);
    return { stats, activity };
  },
  economia: async (player) => ({ economy: await findEconomy(player.id) }),
  social: async (player) => {
    const [social, account] = await Promise.all([findSocial(player.id), findAccount(player)]);
    return { social, account };
  },
};
