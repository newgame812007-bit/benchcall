// Understands the caller. With ANTHROPIC_API_KEY it uses Claude to choose a function;
// without a key, or if the request fails, the rules in rules.js take over.
import { SPECS, run } from "./tools.js";
import { BenchError } from "./chem.js";
import { parse } from "./rules.js";
import { digits } from "./speech.js";

const numbers = (s) => (digits(s).match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
const HELP = "I can work out dilutions, how much to weigh, calibration standards, averages and recoveries, run timers, and write in your notebook. What do you need?";
const SYSTEM = `You are BenchCall, a voice assistant on the phone with someone working at a laboratory bench with gloves on.
Rules:
- Every calculation, timer and notebook action goes through a tool. Never calculate or estimate a number yourself.
- If a value, unit or compound is missing or unclear, ask one short question instead of guessing. Never invent a purity or hydrate.
- Notebook entries keep the caller's words and numbers exactly.
- Replies are spoken aloud: one or two short plain sentences, no lists, symbols or markdown.
- You do not give synthesis routes, or advice on hazardous procedures; say to check the SDS and their supervisor. For an injury, fire or spill, tell them to hang up and call local emergency services now.
- Speech recognition makes mistakes. If the words make no sense, ask them to repeat.`;

export class Brain {
  constructor({ apiKey, model, fetchImpl = fetch, timeoutMs = 8000, log = console } = {}) {
    Object.assign(this, { apiKey, model, fetchImpl, timeoutMs, log });
  }
  async reply(session, said, signal) {
    if (this.apiKey) {
      try { return await this.#model(session, said, signal); }
      catch (e) { if (signal?.aborted) throw e; this.log.warn("model unavailable, using rules:", e.message); }
    }
    const hit = parse(said);
    return hit ? this.#act(hit.name, hit.args, session).text : `Sorry, I didn't get that. ${HELP}`;
  }
  #act(name, args, session) {
    try { return { ok: true, text: run(name, args ?? {}, session) }; }
    catch (e) { if (e instanceof BenchError) return { ok: false, text: e.message }; this.log.error(e); return { ok: false, text: "Something went wrong with that. Please try again." }; }
  }
  async #model(session, said, signal) {
    const messages = [...session.history, { role: "user", content: said }];
    const res = await this.fetchImpl("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": this.apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: this.model, max_tokens: 400, system: SYSTEM, tools: SPECS, messages }),
      signal: AbortSignal.any([AbortSignal.timeout(this.timeoutMs), ...(signal ? [signal] : [])]),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { content = [] } = await res.json();
    signal?.throwIfAborted();
    // A result is spoken exactly as the tool wrote it, so the model can't alter a number on the way out.
    const calls = content.filter((b) => b.type === "tool_use");
    const text = calls.length ? calls.map((c) => this.#act(c.name, c.input, session).text).join(" ")
      : content.filter((b) => b.type === "text").map((b) => b.text).join(" ").trim();
    if (!text) throw new Error("empty reply");
    // Without a tool call, the only numbers it may say are ones already heard in this call.
    if (!calls.length) {
      const known = new Set(numbers(messages.map((m) => m.content).join(" ")));
      if (numbers(text).some((n) => !known.has(n))) throw new Error("reply contained a number no tool produced");
    }
    session.history = [...messages, { role: "assistant", content: text }].slice(-12);
    return text;
  }
}
export { HELP };
