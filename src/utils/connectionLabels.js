// The words for what the proxy (HyzenFicha) stores in hyzen_connections: platforms, input, the login flags, places and
// the IP cut to its network half. Same words as the site (ConnectionLabels.php) and the in-game record (HyzenStaff).

const PLATFORMS = {
  ANDROID: "Android",
  IOS: "iPhone/iPad",
  MAC_OS: "macOS",
  FIRE_OS: "Fire OS",
  GEAR_VR: "Gear VR",
  HOLOLENS: "HoloLens",
  WINDOWS_10: "Windows",
  WINDOWS: "Windows",
  DEDICATED: "Servidor",
  TVOS: "Apple TV",
  PLAYSTATION: "PlayStation",
  SWITCH: "Switch",
  XBOX_ONE: "Xbox",
  WINDOWS_PHONE: "Windows Phone",
  LINUX: "Linux",
};

// code => [label, what it means]. The first four make an entry suspicious; the rest are only worth a look.
const FLAGS = {
  "plataforma-falsa": ["Plataforma falsa", "o aparelho diz ser um, mas a cópia do jogo é de outro"],
  toolbox: ["Toolbox", "nome do celular no formato do Toolbox (cliente modificado)"],
  "sem-xbox": ["Sem conta Xbox", "entrou sem a conta Xbox confirmada"],
  "sem-id-aparelho": ["Sem ID do aparelho", "o jogo não mandou o ID do aparelho"],
  emulador: ["Emulador", "Android rodando num emulador de PC"],
  "modelo-vazio": ["Sem modelo", "celular que não disse o modelo"],
  "mouse-no-celular": ["Mouse no celular", "celular jogando com mouse e teclado"],
};

const SUSPICIOUS = new Set(["plataforma-falsa", "toolbox", "sem-xbox", "sem-id-aparelho"]);

const INPUTS = { mouse: "Mouse e teclado", toque: "Toque", controle: "Controle", vr: "VR", outro: "Outro" };

export function platform(deviceOs) {
  return deviceOs ? (PLATFORMS[deviceOs] ?? deviceOs) : "Desconhecido";
}

// "Android · SAMSUNG SM-A515F", the model left out when the game didn't send one.
export function device(deviceOs, model) {
  const name = String(model ?? "").trim();
  return platform(deviceOs) + (name ? ` · ${name}` : "");
}

export function input(mode) {
  return mode ? (INPUTS[mode] ?? mode) : "—";
}

export function place(city, region, country) {
  const parts = [city, region !== city ? region : null, country].filter(Boolean);
  return parts.length ? parts.join(", ") : "Desconhecida";
}

export function flagCodes(flags) {
  return flags ? String(flags).split(",").filter(Boolean) : [];
}

export function flagLine(code) {
  const [label, hint] = FLAGS[code] ?? [code, ""];
  return `${SUSPICIOUS.has(code) ? "🚩" : "🔸"} **${label}**${hint ? ` — ${hint}` : ""}`;
}

export function isSuspicious(code) {
  return SUSPICIOUS.has(code);
}

// Only the network half of the address ("189.6.*.*"): the whole IP stays on the site, for who may see it there.
export function maskedIp(ip) {
  if (!ip) return "apagado (antigo)";
  if (ip.includes(".")) {
    const parts = ip.split(".");
    return parts.length === 4 ? `${parts[0]}.${parts[1]}.*.*` : "oculto";
  }
  const groups = ip.split(":");
  return groups.length > 2 ? `${groups[0]}:${groups[1]}:*` : "oculto";
}
