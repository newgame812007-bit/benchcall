// Append-only notebook and persistent timers, one JSON-lines file each.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export class Store {
  constructor(dir, secret) {
    this.dir = dir; this.secret = secret;
    fs.mkdirSync(dir, { recursive: true });
    this.entries = this.#load("notebook.jsonl");
    this.timers = new Map();
    for (const t of this.#load("timers.jsonl")) t.done ? this.timers.delete(t.id) : this.timers.set(t.id, t);
  }
  #load(f) {
    const p = path.join(this.dir, f);
    if (!fs.existsSync(p)) return [];
    return fs.readFileSync(p, "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  }
  #append(f, o) { fs.appendFileSync(path.join(this.dir, f), JSON.stringify(o) + "\n", { mode: 0o600 }); }
  // The phone number itself is never written to the notebook.
  owner(phone) { return crypto.createHmac("sha256", this.secret).update(String(phone)).digest("hex").slice(0, 24); }
  viewKey(owner) { return crypto.createHmac("sha256", this.secret).update("view:" + owner).digest("hex").slice(0, 32); }
  ownerByViewKey(key) {
    const k = Buffer.from(String(key));
    return [...new Set(this.entries.map((e) => e.owner))].find((o) => { const v = Buffer.from(this.viewKey(o)); return v.length === k.length && crypto.timingSafeEqual(v, k); });
  }
  add(owner, text, corrects = null) {
    const e = { n: this.list(owner).length + 1, owner, at: new Date().toISOString(), text, corrects };
    this.entries.push(e); this.#append("notebook.jsonl", e); return e;
  }
  list(owner) { return this.entries.filter((e) => e.owner === owner); }
  addTimer(t) { this.timers.set(t.id, t); this.#append("timers.jsonl", t); }
  endTimer(id) { if (this.timers.delete(id)) this.#append("timers.jsonl", { id, done: true }); }
}
