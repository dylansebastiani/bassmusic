// What a show page may report. Anything else is dropped, so nothing personal can end up in the table.
export const STEPS = ["view", "tickets", "pick", "form", "submit", "pay", "paid", "error"];
export const ERRORS = ["name", "email", "phone", "max", "soldout", "connection", "load", "other"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const word = (v, max) => { const s = String(v ?? "").toLowerCase().trim().slice(0, max); return /^[a-z0-9][a-z0-9._-]*$/.test(s) ? s : null; };

export const isBot = (ua) => !ua || /bot|crawl|spider|headless|externalhit|preview|lighthouse/i.test(ua);

export function cleanStep(b) {
  if (!b || typeof b !== "object") return null;
  const event_slug = word(b.slug, 80), step = STEPS.includes(b.step) ? b.step : null;
  if (!event_slug || !step || !UUID.test(String(b.visit || ""))) return null;
  let detail = "";
  if (step === "error") { if (!ERRORS.includes(b.detail)) return null; detail = b.detail; }
  if (step === "pick") detail = word(b.detail, 40) || "";
  return { event_slug, visit: String(b.visit).toLowerCase(), step, detail, device: b.device === "desktop" ? "desktop" : "phone", source: word(b.source, 40), ref: word(b.ref, 40) };
}
