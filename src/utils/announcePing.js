// O cargo @everyone tem o mesmo ID do servidor — por isso escolher ele no seletor de
// cargos já funciona pra "marcar todo mundo" sem precisar de um caso especial separado.
export function getPingMention(cfg) {
  return cfg.announcePingRoleId ? `<@&${cfg.announcePingRoleId}>` : null;
}

/**
 * O começo de uma mensagem que marca o cargo de anúncios, com as menções liberadas só para ele (um @everyone
 * escrito no resto do texto nunca marca ninguém). O cargo @everyone vai escrito como "@everyone", que é como o
 * Discord marca todo mundo. needsMentionEveryone: o bot precisa da permissão "Mencionar @everyone, @here e todos
 * os cargos" no canal (para o @everyone e para um cargo que não está marcado como mencionável).
 */
export function buildAnnouncePing(guild, cfg) {
  const roleId = cfg.announcePingRoleId;
  if (!roleId) return { content: null, allowedMentions: { parse: [] }, needsMentionEveryone: false };
  if (roleId === guild.id) return { content: "@everyone", allowedMentions: { parse: ["everyone"] }, needsMentionEveryone: true };
  return {
    content: `<@&${roleId}>`,
    allowedMentions: { parse: [], roles: [roleId] },
    needsMentionEveryone: !guild.roles.cache.get(roleId)?.mentionable,
  };
}
