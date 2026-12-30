// The functions the caller can reach by voice. Each returns the exact sentence to speak.
import * as chem from "./chem.js";
import { sayVolume, sayMass, sayUnit, sayDuration, sig } from "./speech.js";

const num = (description) => ({ type: "number", description });
const str = (description) => ({ type: "string", description });
const vol = { final_volume: num("Final volume"), volume_unit: { type: "string", enum: chem.UNITS.volume } };
const cu = { type: "string", enum: chem.UNITS.concentration };
const obj = (properties, required) => ({ type: "object", properties, required });

export const SPECS = [
  { name: "dilution", description: "How much stock and diluent to mix (C1V1=C2V2).", input_schema: obj({ stock: num("Stock concentration"), stock_unit: cu, target: num("Wanted concentration"), target_unit: cu, ...vol, compound: str("Only if one unit is molar and the other by mass") }, ["stock", "stock_unit", "target", "target_unit", "final_volume", "volume_unit"]) },
  { name: "weigh", description: "Mass of a compound to weigh for a solution.", input_schema: obj({ compound: str("English name or formula, hydrate included, e.g. CuSO4.5H2O"), concentration: num("Wanted concentration"), concentration_unit: cu, ...vol, purity_percent: num("Purity in percent, only if the caller says it") }, ["compound", "concentration", "concentration_unit", "final_volume", "volume_unit"]) },
  { name: "standards", description: "Volumes of stock for a calibration series.", input_schema: obj({ stock: num("Stock concentration"), stock_unit: cu, levels: { type: "array", items: { type: "number" } }, level_unit: cu, ...vol, compound: str("Only for mixed molar and mass units") }, ["stock", "stock_unit", "levels", "level_unit", "final_volume", "volume_unit"]) },
  { name: "stats", description: "Mean, standard deviation and RSD of replicates.", input_schema: obj({ values: { type: "array", items: { type: "number" } } }, ["values"]) },
  { name: "recovery", description: "Spike recovery in percent.", input_schema: obj({ spiked: num("Spiked result"), unspiked: num("Unspiked result"), added: num("Amount added, same unit") }, ["spiked", "unspiked", "added"]) },
  { name: "propose_entry", description: "Read a notebook entry back. It is NOT saved until the caller says yes.", input_schema: obj({ text: str("The entry in the caller's own words, numbers unchanged"), corrects: num("Number of the earlier entry this corrects, if any") }, ["text"]) },
  { name: "read_entries", description: "Read the latest notebook entries.", input_schema: obj({ count: num("How many, 1 to 5") }, []) },
  { name: "start_timer", description: "Start a timer. If the caller has hung up when it ends, they are phoned back.", input_schema: obj({ seconds: num("Length in seconds"), label: str("What it is for") }, ["seconds"]) },
  { name: "list_timers", description: "Time left on running timers.", input_schema: obj({}, []) },
  { name: "cancel_timer", description: "Cancel a timer.", input_schema: obj({ label: str("Which one") }, []) },
];

export function run(name, args, s) {
  switch (name) {
    case "dilution": {
      const r = chem.dilution(args);
      return `Take ${sayVolume(r.take_l)} of stock and bring it up to ${sayVolume(r.final_l)}. That is a ${sig(r.factor, 3)} fold dilution.` +
        (r.too_small ? " That volume is hard to pipette accurately, so consider an intermediate dilution." : "");
    }
    case "weigh": {
      const r = chem.weigh(args);
      return `Weigh ${sayMass(r.grams)} of ${args.compound}, dissolve it, and bring it up to ${sayVolume(r.final_l)}. I used a molar mass of ${sig(r.molar_mass, 5)}` +
        (r.purity !== 100 ? ` and ${sig(r.purity)} percent purity.` : ".");
    }
    case "standards": {
      const rows = chem.standards(args), u = sayUnit(args.level_unit ?? args.stock_unit);
      return `For ${sayVolume(rows[0].final_l)} each: ` + rows.map((r) => `${sig(r.level)} ${u}, take ${sayVolume(r.take_l)}`).join("; ") + "." +
        (rows.some((r) => r.too_small) ? " The smallest volumes are hard to pipette accurately, so consider an intermediate stock." : "");
    }
    case "stats": {
      const r = chem.stats(args);
      return `${r.n} values. Mean ${sig(r.mean)}, standard deviation ${sig(r.sd, 3)}` + (r.rsd === null ? "." : `, relative standard deviation ${sig(r.rsd, 3)} percent.`);
    }
    case "recovery": return `The recovery is ${sig(chem.recovery(args).percent)} percent.`;
    case "propose_entry": {
      const text = String(args.text ?? "").trim().slice(0, 400);
      if (!text) throw new chem.BenchError("Tell me what to write down.");
      const c = args.corrects ? Math.round(Number(args.corrects)) : null;
      if (c && !s.store.list(s.owner).some((e) => e.n === c)) throw new chem.BenchError(`There is no entry number ${c}.`);
      s.pending = { text, corrects: c };
      return `I heard: ${text}. ${c ? `This corrects entry ${c}. ` : ""}Shall I save it?`;
    }
    case "read_entries": {
      const last = s.store.list(s.owner).slice(-Math.min(5, Math.max(1, Math.round(args.count || 1))));
      return last.length ? last.map((e) => `Entry ${e.n}: ${e.text}.`).join(" ") : "Your notebook is empty.";
    }
    case "start_timer": {
      const t = s.timers.start(s.owner, s.phone, args.seconds, args.label);
      return `${t.label === "timer" ? "Timer" : `Timer for ${t.label}`} set for ${sayDuration(Math.round((t.due - Date.now()) / 1000))}. ${s.phone.startsWith("guest:") ? "Stay on the line, because I can't call a hidden number." : "If you hang up, I'll call you back."}`;
    }
    case "list_timers": {
      const all = s.timers.list(s.owner);
      return all.length ? all.map((t) => `${t.label}: ${sayDuration(Math.max(0, Math.round((t.due - Date.now()) / 1000)))} left.`).join(" ") : "No timers are running.";
    }
    case "cancel_timer": return `Cancelled: ${s.timers.cancel(s.owner, args.label).label}.`;
    default: throw new chem.BenchError("I can't do that.");
  }
}

export function answerPending(s, yes) {
  const p = s.pending; s.pending = null;
  if (!yes) return "Not saved. Say it again when you're ready.";
  const e = s.store.add(s.owner, p.text, p.corrects);
  return `Saved as entry ${e.n}.`;
}
