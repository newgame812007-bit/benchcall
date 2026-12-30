// Works with no AI key: covers the common phrasings, and is the fallback if the model is down.
import { digits } from "./speech.js";

const N = "(\\d+(?:\\.\\d+)?)";
const CONC = [[/^milli\s?molar|^mm\b/, "mM"], [/^micro\s?molar|^um\b/, "uM"], [/^nano\s?molar|^nm\b/, "nM"], [/^molar|^m\b/, "M"],
  [/^p\.?\s?p\.?\s?m|^parts per million/, "ppm"], [/^p\.?\s?p\.?\s?b|^parts per billion/, "ppb"], [/^milligrams? per milliliters?|^mg\/ml/, "mg/mL"],
  [/^milligrams? per liters?|^mg\/l/, "mg/L"], [/^micrograms? per milliliters?|^ug\/ml/, "ug/mL"], [/^micrograms? per liters?|^ug\/l/, "ug/L"],
  [/^grams? per liters?|^g\/l/, "g/L"], [/^percent|^%/, "%"]];
const VOL = [[/^milliliters?|^mls?\b/, "mL"], [/^microliters?|^ul\b/, "uL"], [/^liters?|^l\b/, "L"]];
const pick = (table, s) => { for (const [re, u] of table) { const m = s.match(re); if (m) return { u, len: m[0].length }; } };

function quantities(t) {
  const out = [];
  for (const m of t.matchAll(new RegExp(N + "\\s*", "g"))) {
    const rest = t.slice(m.index + m[0].length), c = pick(CONC, rest), v = pick(VOL, rest);
    out.push({ n: Number(m[1]), at: m.index, conc: c?.u, vol: c ? undefined : v?.u });
  }
  return out;
}
const DUR = { hour: 3600, minute: 60, second: 1 };
function seconds(t) {
  let s = 0;
  for (const m of t.matchAll(new RegExp(N + "\\s*(hour|minute|second)", "g"))) s += Number(m[1]) * DUR[m[2]];
  return s + (/\bhalf an hour\b/.test(t) ? 1800 : 0) + (/\ban hour\b/.test(t) && !/half an hour/.test(t) ? 3600 : 0);
}

export function parse(raw) {
  const said = digits(raw.trim()), t = said.toLowerCase().replace(/[µμ]/g, "u").replace(/litre/g, "liter").replace(/[?!]/g, "");
  const entry = said.match(/^(?:please\s+)?(?:log|note|record|write down|save)(?:\s+that)?[\s:,]+(.+)$/i);
  if (entry) return { name: "propose_entry", args: { text: entry[1].replace(/[.\s]+$/, "") } };
  const fix = said.match(/^correct(?:ion)?(?:\s+(?:to|for))?\s+entry\s+(?:number\s+)?(\d+)[\s:,]+(?:to\s+)?(.+)$/i);
  if (fix) return { name: "propose_entry", args: { corrects: Number(fix[1]), text: fix[2].replace(/[.\s]+$/, "") } };
  if (/\b(read|last|latest)\b.*\b(entr|note|notebook)/.test(t)) return { name: "read_entries", args: { count: Number(t.match(/\d+/)?.[0] ?? 1) } };
  if (/\b(cancel|stop)\b.*\btimer/.test(t)) return { name: "cancel_timer", args: { label: t.match(/(?:cancel|stop) (?:the |my )?(.*?)\s*timer/)?.[1] ?? "" } };
  if (/(time|long).*(left|remaining)|\b(list|check)\b.*timer/.test(t)) return { name: "list_timers", args: {} };
  if (/\btimer\b|\bremind me\b|\bcall me back\b/.test(t) && seconds(t)) return { name: "start_timer", args: { seconds: seconds(t), label: t.match(/(?:hours?|minutes?|seconds?|an hour)\s+(?:timer\s+)?(?:for|to)\s+(?:the\s+)?(.+?)[.\s]*$/)?.[1] ?? "timer" } };
  const q = quantities(t);
  if (/\brecovery\b/.test(t) && q.length === 3) return { name: "recovery", args: { spiked: q[0].n, unspiked: q[1].n, added: q[2].n } };
  if (/\b(mean|average|standard deviation|r\s?s\s?d)\b/.test(t) && q.length >= 2) return { name: "stats", args: { values: q.map((x) => x.n) } };
  const v = q.findLast((x) => x.vol), c = q.filter((x) => x !== v && !x.vol);
  if (/\b(standards?|calibration|series)\b/.test(t) && v && c.length >= 2) {
    const s = c.find((x) => /(from|stock)[^\d]*$/.test(t.slice(0, x.at))) ?? c[0], levels = c.filter((x) => x !== s);
    const unit = s.conc ?? levels.at(-1).conc;
    if (unit) return { name: "standards", args: { stock: s.n, stock_unit: unit, levels: levels.map((x) => x.n), level_unit: levels.findLast((x) => x.conc)?.conc ?? unit, final_volume: v.n, volume_unit: v.vol } };
  }
  if (/\bdilut|\bstock\b/.test(t) && v && c.length === 2 && (c[0].conc || c[1].conc)) {
    const [a, b] = c[0].n >= c[1].n || (c[0].conc && c[1].conc && c[0].conc !== c[1].conc) ? c : [c[1], c[0]];
    return { name: "dilution", args: { stock: a.n, stock_unit: a.conc ?? b.conc, target: b.n, target_unit: b.conc ?? a.conc, final_volume: v.n, volume_unit: v.vol } };
  }
  if (/\b(weigh|how much|how many grams|prepare|make)\b/.test(t) && v && c.length >= 1 && c[0].conc) {
    const m = said.match(/(?:how much|how many grams of|grams of|weigh)\s+(.+?)\s+(?:do i|should i|for|to)\b/i) ?? said.match(/(?:molar|percent|liter|ppm|\bM|mM)\s+(?:of\s+)?([A-Za-z][A-Za-z0-9(). ]+?)[.?\s]*$/);
    if (m) return { name: "weigh", args: { compound: m[1].replace(/^of\s+/i, ""), concentration: c[0].n, concentration_unit: c[0].conc, final_volume: v.n, volume_unit: v.vol } };
  }
  return null;
}
