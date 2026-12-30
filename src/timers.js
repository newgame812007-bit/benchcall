// Timers outlive the call: if you hung up, BenchCall phones you back.
import crypto from "node:crypto";
import { BenchError } from "./chem.js";

const MAX_SECONDS = 12 * 3600, MAX_PER_CALLER = 5;

export class Timers {
  constructor(store, { onLive, callBack, log = console }) {
    Object.assign(this, { store, onLive, callBack, log }); this.handles = new Map();
    for (const t of store.timers.values()) this.#arm(t);
  }
  start(owner, phone, seconds, label) {
    const s = Math.round(Number(seconds));
    if (!(s >= 1)) throw new BenchError("Tell me how long the timer should run.");
    if (s > MAX_SECONDS) throw new BenchError("Twelve hours is the longest timer I can keep.");
    if (this.list(owner).length >= MAX_PER_CALLER) throw new BenchError("You already have five timers running.");
    const t = { id: crypto.randomUUID(), owner, phone, label: String(label || "timer").slice(0, 60), due: Date.now() + s * 1000 };
    this.store.addTimer(t); this.#arm(t); return t;
  }
  list(owner) { return [...this.store.timers.values()].filter((t) => t.owner === owner).sort((a, b) => a.due - b.due); }
  cancel(owner, label) {
    const all = this.list(owner), want = String(label || "").toLowerCase();
    const hit = want ? all.filter((t) => t.label.toLowerCase().includes(want)) : all;
    if (hit.length !== 1) throw new BenchError(hit.length ? "You have more than one. Tell me which timer to cancel." : "I can't find that timer.");
    clearTimeout(this.handles.get(hit[0].id)); this.store.endTimer(hit[0].id); return hit[0];
  }
  #arm(t) { this.handles.set(t.id, setTimeout(() => this.#fire(t), Math.max(0, t.due - Date.now()))); }
  async #fire(t) {
    this.handles.delete(t.id); this.store.endTimer(t.id);
    try { if (!this.onLive(t)) await this.callBack(t); } catch (e) { this.log.error("timer callback failed:", e.message); }
  }
  stop() { for (const h of this.handles.values()) clearTimeout(h); }
}
