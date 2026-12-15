import fs from "node:fs";
import dotenv from "dotenv";

// On the panel, Reinstall Server writes .env again from the panel's variables only, so a setting someone added to .env
// by hand (CLAN_DISCORD_TOKEN) is gone after every reinstall. .env.local is left alone, so a hand-added setting is
// copied there once: from then on it survives the reinstall. Only on the panel (Wings sets P_SERVER_UUID), where the
// panel's variables are already in the environment before .env is read; values are never logged.

const ENV_FILE = ".env";
const LOCAL_FILE = ".env.local";
const PLAIN_VALUE = /^[\w.\-:/+=@,]*$/;

// panelKeys: the environment's names before .env was loaded.
export function keepHandAddedSettings(panelKeys) {
  if (!process.env.P_SERVER_UUID || !fs.existsSync(ENV_FILE)) return;
  try {
    const fromEnv = dotenv.parse(fs.readFileSync(ENV_FILE));
    const local = fs.existsSync(LOCAL_FILE) ? fs.readFileSync(LOCAL_FILE, "utf8") : "";
    const inLocal = dotenv.parse(local);

    const lines = [];
    const kept = [];
    for (const [key, value] of Object.entries(fromEnv)) {
      if (panelKeys.has(key) || key in inLocal || value === "") continue;
      const line = envLine(key, value);
      if (!line) {
        console.warn(`[config] ${key} está no .env com um valor que não dá para copiar: coloque no ${LOCAL_FILE} à mão.`);
        continue;
      }
      lines.push(line);
      kept.push(key);
    }
    if (lines.length === 0) return;

    const separator = local === "" || local.endsWith("\n") ? "" : "\n";
    fs.appendFileSync(LOCAL_FILE, separator + lines.join("\n") + "\n", { mode: 0o600 });
    console.log(`[config] ${kept.join(", ")} copiado(s) do .env para o ${LOCAL_FILE}: o Reinstall Server não apaga mais.`);
  } catch (err) {
    console.error(`[config] Não deu para atualizar o ${LOCAL_FILE}:`, err.message);
  }
}

function envLine(key, value) {
  if (value.includes("\n") || value.includes("\r")) return null;
  if (PLAIN_VALUE.test(value)) return `${key}=${value}`;
  if (!value.includes('"')) return `${key}="${value}"`;
  return null;
}
