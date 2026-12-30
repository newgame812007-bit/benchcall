import test from "node:test";
import assert from "node:assert/strict";
import * as chem from "../src/chem.js";
import { digits, sig, sayVolume, sayMass, sayDuration } from "../src/speech.js";
import { parse } from "../src/rules.js";

const near = (a, b, tol = 1e-3) => assert.ok(Math.abs(a - b) <= Math.abs(b) * tol, `${a} vs ${b}`);

test("molar masses match published values", () => {
  for (const [c, m] of [["NaCl", 58.44], ["CuSO4.5H2O", 249.68], ["(NH4)2SO4", 132.14], ["K2Cr2O7", 294.18], ["potassium hydrogen phthalate", 204.22], ["disodium EDTA dihydrate", 372.24], ["Tris", 121.14], ["caffeine", 194.19], ["CO", 28.01], ["Co", 58.933]]) near(chem.molarMass(c).mass, m);
  for (const bad of ["", "unobtainium", "Na(Cl", "NaCl)", "2", "NaCl..H2O", "()"]) assert.throws(() => chem.molarMass(bad), chem.BenchError, bad);
});
test("dilution", () => {
  near(chem.dilution({ stock: 1000, stock_unit: "ppm", target: 5, target_unit: "mg/L", final_volume: 50, volume_unit: "mL" }).take_l, 0.25e-3);
  near(chem.dilution({ stock: 12, stock_unit: "M", target: 100, target_unit: "mM", final_volume: 1, volume_unit: "L" }).take_l, 8.3333e-3);
  near(chem.dilution({ stock: 1, stock_unit: "M", target: 584.4, target_unit: "ppm", final_volume: 100, volume_unit: "mL", compound: "NaCl" }).take_l, 1e-3);
  const base = { stock: 5, stock_unit: "ppm", target: 10, target_unit: "ppm", final_volume: 1, volume_unit: "L" };
  assert.throws(() => chem.dilution(base), /not weaker/);
  assert.throws(() => chem.dilution({ ...base, target: 1, target_unit: "mM" }), /compound/);
  assert.throws(() => chem.dilution({ ...base, target: 0 }), chem.BenchError);
  assert.throws(() => chem.dilution({ ...base, volume_unit: "cups" }), chem.BenchError);
});
test("weigh, with purity", () => {
  near(chem.weigh({ compound: "sodium chloride", concentration: 0.1, concentration_unit: "M", final_volume: 500, volume_unit: "mL" }).grams, 2.922);
  near(chem.weigh({ compound: "NaOH", concentration: 1, concentration_unit: "M", final_volume: 1, volume_unit: "L", purity_percent: 97 }).grams, 41.234);
  assert.throws(() => chem.weigh({ compound: "NaOH", concentration: 1, concentration_unit: "M", final_volume: 1, volume_unit: "L", purity_percent: 120 }), chem.BenchError);
});
test("statistics use n-1", () => {
  const r = chem.stats({ values: [9.8, 10.1, 10.0] });
  near(r.mean, 9.96667); near(r.sd, 0.152753); near(r.rsd, 1.53264);
  near(chem.recovery({ spiked: 14.6, unspiked: 5.1, added: 10 }).percent, 95);
});
test("spoken numbers", () => {
  assert.equal(digits("zero point two five molar"), "0.25 molar");
  assert.equal(digits("one hundred and twenty"), "100 and 20");
  assert.equal(digits("two thousand five hundred, please"), "2500, please");
  assert.equal(digits("point five"), "0.5");
  assert.equal(digits("1,000 ppm"), "1000 ppm");
  assert.equal(digits("nine, ten, eleven"), "9, 10, 11");
  assert.equal(digits("twenty-five minutes"), "25 minutes");
});
test("numbers by ear", () => {
  assert.equal(sig(2.5), "2.5"); assert.equal(sig(1000), "1000"); assert.equal(sig(12345), "12350"); assert.equal(sig(0.000123456), "0.0001235");
  assert.equal(sayVolume(0.25e-3), "250 microliters"); assert.equal(sayVolume(1e-3), "1 milliliter"); assert.equal(sayMass(2.922), "2.922 grams");
  assert.equal(sayDuration(5400), "1 hour 30 minutes");
});
test("phrases understood without a model", () => {
  const is = (s, name, args) => { const p = parse(s); assert.equal(p?.name, name, s); for (const [k, v] of Object.entries(args)) assert.deepEqual(p.args[k], v, `${s} -> ${k}`); };
  is("Dilute 1000 ppm to 5 ppm in 50 milliliters", "dilution", { stock: 1000, stock_unit: "ppm", target: 5, final_volume: 50, volume_unit: "mL" });
  is("How do I get 50 mL of 5 ppm from a one thousand ppm stock?", "dilution", { stock: 1000, target: 5, final_volume: 50 });
  is("How much sodium chloride do I need for 500 mL of zero point one molar?", "weigh", { compound: "sodium chloride", concentration: 0.1, concentration_unit: "M", final_volume: 500 });
  is("Make 250 mL of 20 millimolar Tris", "weigh", { compound: "Tris", concentration: 20, concentration_unit: "mM" });
  is("Standards of 1, 2, 5 and 10 ppm from a 100 ppm stock in 50 mL", "standards", { stock: 100, levels: [1, 2, 5, 10], final_volume: 50 });
  is("Log sample twelve pH seven point two.", "propose_entry", { text: "sample 12 pH 7.2" });
  is("Correct entry 3 to pH 7.4", "propose_entry", { corrects: 3, text: "pH 7.4" });
  is("Set a timer for 1 hour 30 minutes for the digestion", "start_timer", { seconds: 5400, label: "digestion" });
  is("Average of 9.8, 10.1 and 10.0", "stats", { values: [9.8, 10.1, 10] });
  is("How much time is left?", "list_timers", {});
  is("Read my last 2 entries", "read_entries", { count: 2 });
  assert.equal(parse("what's the weather"), null);
});
