// How the affiliates' money is written, the same as the site: "R$ 50,00", and a payment's number "PG-00012".

export function brl(cents) {
  return (Number(cents) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function payoutNumber(id) {
  return `PG-${String(id).padStart(5, "0")}`;
}

// Text cut to fit an embed field.
export function clip(text, max) {
  const clean = String(text ?? "").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

// Names can carry Discord markdown (an underscore in a nick).
export function escapeMarkdown(text) {
  return String(text).replace(/([\\*_`~|>])/g, "\\$1");
}
