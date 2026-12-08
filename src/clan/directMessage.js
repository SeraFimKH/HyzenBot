import { RESTJSONErrorCodes } from "discord.js";

// A private message to a Discord user, tried by each bot in turn (the Hyzen Clan bot first, then the Hyzen Network
// bot): a bot can only write to someone who shares a server with it and accepts messages. True when one got through.

const UNREACHABLE = new Set([RESTJSONErrorCodes.CannotSendMessagesToThisUser, RESTJSONErrorCodes.UnknownUser]);

export async function sendDirect(clients, discordId, payload) {
  for (const client of clients) {
    if (!client?.isReady()) continue;
    try {
      const user = await client.users.fetch(discordId);
      await user.send(payload);
      return true;
    } catch (err) {
      if (!UNREACHABLE.has(err.code)) throw err;
    }
  }
  return false;
}
