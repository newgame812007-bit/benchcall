// All arithmetic lives here. The language model never calculates anything:
// it picks a function and fills in the arguments, this file does the maths.

// IUPAC abridged standard atomic weights for elements met at the bench.
const AW = {
  H: 1.008, He: 4.0026, Li: 6.94, Be: 9.0122, B: 10.81, C: 12.011, N: 14.007, O: 15.999, F: 18.998,
  Ne: 20.18, Na: 22.99, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974, S: 32.06, Cl: 35.45, Ar: 39.95,
  K: 39.098, Ca: 40.078, Sc: 44.956, Ti: 47.867, V: 50.942, Cr: 51.996, Mn: 54.938, Fe: 55.845,
  Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38, Ga: 69.723, Ge: 72.63, As: 74.922, Se: 78.971,
  Br: 79.904, Rb: 85.468, Sr: 87.62, Y: 88.906, Zr: 91.224, Nb: 92.906, Mo: 95.95, Ru: 101.07,
  Rh: 102.91, Pd: 106.42, Ag: 107.87, Cd: 112.41, In: 114.82, Sn: 118.71, Sb: 121.76, Te: 127.6,
  I: 126.9, Cs: 132.91, Ba: 137.33, La: 138.91, Ce: 140.12, W: 183.84, Pt: 195.08, Au: 196.97,
  Hg: 200.59, Tl: 204.38, Pb: 207.2, Bi: 208.98,
};

export const COMPOUNDS = {
  "sodium chloride": "NaCl", "potassium chloride": "KCl", "sodium hydroxide": "NaOH",
  "potassium hydroxide": "KOH", "calcium chloride": "CaCl2", "calcium chloride dihydrate": "CaCl2.2H2O",
  "magnesium chloride hexahydrate": "MgCl2.6H2O", "magnesium sulfate heptahydrate": "MgSO4.7H2O",
  "copper sulfate": "CuSO4", "copper sulfate pentahydrate": "CuSO4.5H2O", "zinc sulfate heptahydrate": "ZnSO4.7H2O",
  "iron two sulfate heptahydrate": "FeSO4.7H2O", "sodium carbonate": "Na2CO3", "sodium bicarbonate": "NaHCO3",
  "potassium nitrate": "KNO3", "silver nitrate": "AgNO3", "ammonium chloride": "NH4Cl",
  "ammonium sulfate": "(NH4)2SO4", "potassium dihydrogen phosphate": "KH2PO4", "potassium permanganate": "KMnO4",
  "potassium dichromate": "K2Cr2O7", "potassium hydrogen phthalate": "C8H5KO4", "sodium thiosulfate pentahydrate": "Na2S2O3.5H2O",
  "sodium acetate": "C2H3NaO2", "disodium edta dihydrate": "C10H14N2Na2O8.2H2O", "boric acid": "H3BO3",
  "oxalic acid dihydrate": "C2H2O4.2H2O", "citric acid": "C6H8O7", "ascorbic acid": "C6H8O6", "glucose": "C6H12O6",
  "sucrose": "C12H22O11", "urea": "CH4N2O", "tris": "C4H11NO3", "glycine": "C2H5NO2", "caffeine": "C8H10N4O2",
  "sodium nitrite": "NaNO2", "sodium nitrate": "NaNO3", "potassium iodide": "KI", "sodium sulfate": "Na2SO4",
};

export class BenchError extends Error {}
const fail = (m) => { throw new BenchError(m); };

export function molarMass(input) {
  const key = String(input).trim().toLowerCase();
  const formula = COMPOUNDS[key] ?? String(input).trim().replace(/[·*•]/g, ".").replace(/\s+/g, "");
  if (!/^[A-Za-z0-9().]+$/.test(formula)) fail(`I don't know the formula of ${input}.`);
  let total = 0;
  for (const part of formula.split(".")) {
    if (!part) fail(`I can't read the formula ${input}.`);
    const lead = part.match(/^\d+/)?.[0] ?? "";
    const { mass, pos } = group(part, lead.length, input);
    if (pos !== part.length) fail(`I can't read the formula ${input}.`);
    total += (lead ? Number(lead) : 1) * mass;
  }
  return { formula, mass: total };
}

function group(s, pos, input) {
  let mass = 0, seen = false;
  while (pos < s.length && s[pos] !== ")") {
    let m;
    if (s[pos] === "(") {
      const inner = group(s, pos + 1, input);
      if (s[inner.pos] !== ")") fail(`I can't read the formula ${input}.`);
      m = inner.mass; pos = inner.pos + 1;
    } else {
      const el = s.slice(pos).match(/^[A-Z][a-z]?/)?.[0];
      const sym = el && (AW[el] ? el : AW[el[0]] ? el[0] : null);
      if (!sym) fail(`I don't know the formula of ${input}.`);
      m = AW[sym]; pos += sym.length;
    }
    const n = s.slice(pos).match(/^\d+/)?.[0] ?? "";
    pos += n.length; mass += m * (n ? Number(n) : 1); seen = true;
  }
  if (!seen) fail(`I can't read the formula ${input}.`);
  return { mass, pos };
}

const VOL = { l: 1, ml: 1e-3, ul: 1e-6 };                       // to litres
const MASS = { kg: 1e3, g: 1, mg: 1e-3, ug: 1e-6 };             // to grams
const MOLAR = { m: 1, mm: 1e-3, um: 1e-6, nm: 1e-9 };           // to mol/L
const MASSCONC = { "g/l": 1, "mg/ml": 1, "mg/l": 1e-3, ppm: 1e-3, "ug/ml": 1e-3, "ug/l": 1e-6, ppb: 1e-6, "%": 10 }; // to g/L

export const UNITS = { volume: Object.keys(VOL), mass: Object.keys(MASS), concentration: [...Object.keys(MOLAR), ...Object.keys(MASSCONC)] };

const norm = (u) => String(u ?? "").trim().toLowerCase().replace(/[µμ]/g, "u");
const pos = (v, what) => { const n = Number(v); if (!Number.isFinite(n) || n <= 0) fail(`${what} must be a number above zero.`); return n; };
const volume = (v, u) => pos(v, "The volume") * (VOL[norm(u)] ?? fail(`I don't know the volume unit ${u}.`));

function conc(v, u, compound) {
  const n = pos(v, "The concentration"), k = norm(u);
  if (k in MOLAR) return { kind: "molar", value: n * MOLAR[k], gl: compound ? n * MOLAR[k] * molarMass(compound).mass : null };
  if (k in MASSCONC) return { kind: "mass", value: n * MASSCONC[k], gl: n * MASSCONC[k] };
  fail(`I don't know the concentration unit ${u}.`);
}

export function dilution({ stock, stock_unit, target, target_unit, final_volume, volume_unit, compound }) {
  const a = conc(stock, stock_unit, compound), b = conc(target, target_unit, compound);
  let ratio;
  if (a.kind === b.kind) ratio = b.value / a.value;
  else if (a.gl && b.gl) ratio = b.gl / a.gl;
  else fail("One value is molar and the other is by mass. Tell me the compound so I can convert.");
  if (ratio >= 1) fail("The target is not weaker than the stock, so diluting can't reach it.");
  const v = volume(final_volume, volume_unit), take = ratio * v;
  return { take_l: take, diluent_l: v - take, final_l: v, factor: 1 / ratio, too_small: take < 10e-6 };
}

export function weigh({ compound, concentration, concentration_unit, final_volume, volume_unit, purity_percent = 100 }) {
  const { formula, mass } = molarMass(compound);
  const c = conc(concentration, concentration_unit, compound), v = volume(final_volume, volume_unit);
  const p = pos(purity_percent, "The purity");
  if (p > 100) fail("The purity can't be above one hundred percent.");
  return { formula, molar_mass: mass, grams: (c.gl * v * 100) / p, final_l: v, purity: p };
}

export function standards({ stock, stock_unit, levels, level_unit, final_volume, volume_unit, compound }) {
  if (!Array.isArray(levels) || !levels.length) fail("Tell me the levels you want.");
  if (levels.length > 10) fail("Ten levels at most, please.");
  return levels.map((l) => ({ level: Number(l), ...dilution({ stock, stock_unit, target: l, target_unit: level_unit ?? stock_unit, final_volume, volume_unit, compound }) }));
}

export function stats({ values }) {
  const x = (values ?? []).map(Number);
  if (x.length < 2 || x.some((n) => !Number.isFinite(n))) fail("I need at least two numbers.");
  const mean = x.reduce((a, b) => a + b, 0) / x.length;
  const sd = Math.sqrt(x.reduce((a, b) => a + (b - mean) ** 2, 0) / (x.length - 1));
  return { n: x.length, mean, sd, rsd: mean === 0 ? null : (100 * sd) / Math.abs(mean) };
}

export function recovery({ spiked, unspiked, added }) {
  const s = Number(spiked), u = Number(unspiked), a = pos(added, "The amount added");
  if (![s, u].every((n) => Number.isFinite(n) && n >= 0)) fail("I need the spiked and unspiked results.");
  return { percent: (100 * (s - u)) / a };
}
