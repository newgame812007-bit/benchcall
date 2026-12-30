// Turning numbers into something a person can follow by ear, and back.

export function sig(n, digits = 4) {
  if (n === 0) return "0";
  const s = Number(n).toPrecision(digits);
  return s.includes("e") ? String(Number(s)) : s.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
}
const plural = (n, unit) => `${n} ${unit}${n === "1" ? "" : "s"}`;
export const sayVolume = (l) => l >= 1 ? plural(sig(l), "liter") : l >= 1e-3 ? plural(sig(l * 1e3), "milliliter") : plural(sig(l * 1e6), "microliter");
export const sayMass = (g) => g >= 1 ? plural(sig(g), "gram") : g >= 1e-3 ? plural(sig(g * 1e3), "milligram") : plural(sig(g * 1e6), "microgram");
const UNIT_WORDS = { m: "molar", mm: "millimolar", um: "micromolar", nm: "nanomolar", ppm: "p p m", ppb: "p p b", "%": "percent",
  "g/l": "grams per liter", "mg/ml": "milligrams per milliliter", "mg/l": "milligrams per liter", "ug/ml": "micrograms per milliliter", "ug/l": "micrograms per liter" };
export const sayUnit = (u) => UNIT_WORDS[String(u).toLowerCase().replace(/[µμ]/g, "u")] ?? u;
export function sayDuration(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = Math.round(sec % 60);
  return [h && plural(String(h), "hour"), m && plural(String(m), "minute"), s && plural(String(s), "second")].filter(Boolean).join(" ") || "0 seconds";
}

const SMALL = Object.fromEntries("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ").map((w, i) => [w, i]));
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const isNum = (w) => w in SMALL || w in TENS || w === "hundred" || w === "thousand";

// "one hundred" -> "100", "zero point two five" -> "0.25"
export function digits(text) {
  const words = text.replace(/(\d),(?=\d{3}\b)/g, "$1").split(/\s+/), out = [];
  for (let i = 0; i < words.length;) {
    const clean = (k) => (words[k] ?? "").toLowerCase().replace(/[,.;?!]+$/, "").replace(/-/g, " ");
    const parts = clean(i).split(" ");
    if (!parts.every(isNum) && !(clean(i) === "point" && clean(i + 1) in SMALL)) { out.push(words[i++]); continue; }
    let total = 0, cur = 0, tail = "";
    const eat = (w) => { if (w in SMALL) cur += SMALL[w]; else if (w in TENS) cur += TENS[w]; else if (w === "hundred") cur = (cur || 1) * 100; else { total += (cur || 1) * 1000; cur = 0; } };
    while (i < words.length && clean(i).split(" ").every(isNum)) { clean(i).split(" ").forEach(eat); tail = words[i].match(/[,.;?!]+$/)?.[0] ?? ""; i++; if (tail) break; }
    let n = String(total + cur);
    if (!tail && clean(i) === "point" && clean(i + 1) in SMALL) {
      i++; let frac = "";
      while (i < words.length && clean(i) in SMALL && SMALL[clean(i)] < 10) { frac += SMALL[clean(i)]; tail = words[i].match(/[,.;?!]+$/)?.[0] ?? ""; i++; if (tail) break; }
      n += "." + frac;
    }
    out.push(n + tail);
  }
  return out.join(" ");
}
