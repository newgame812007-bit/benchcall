// One phone call. Speaks the ConversationRelay WebSocket protocol.
import { answerPending } from "./tools.js";

const YES = /^(yes|yeah|yep|yup|correct|right|save it|please do|go ahead|that's right|confirm|ok|okay|sure)\b/i;
const NO = /^(no|nope|wrong|cancel|don't|do not|discard|stop)\b/i;
const BYE = /^(goodbye|good bye|bye|bye bye|hang up|that's all|that is all)\b[\s.!,a-z]{0,20}$/i;

export class Session {
  constructor({ ws, phone, store, timers, brain, onTurn = () => {} }) {
    Object.assign(this, { ws, phone, store, timers, brain, onTurn });
    this.owner = store.owner(phone); this.history = []; this.pending = null; this.heard = ""; this.queue = Promise.resolve();
  }
  send(o) { if (this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  say(text, extra = {}) { this.onTurn("agent", text); this.send({ type: "text", token: text, last: true, ...extra }); }
  announce(t) { this.say(`Time's up: ${t.label}.`, { interruptible: false }); }

  handle(m) {
    if (m.type === "prompt") {
      this.heard = `${this.heard} ${m.voicePrompt ?? ""}`.trim();
      if (m.last === false) return;
      const said = this.heard.slice(0, 1000); this.heard = "";
      if (said) this.#take(said);
    } else if (m.type === "interrupt") this.abort?.abort();
    else if (m.type === "dtmf" && this.pending) { if (m.digit === "1") this.say(answerPending(this, true)); else if (m.digit === "2") this.say(answerPending(this, false)); }
    else if (m.type === "error") this.onTurn("error", m.description ?? "");
  }
  #take(said) {
    this.onTurn("caller", said);
    this.queue = this.queue.then(() => this.#answer(said)).catch((e) => { if (e.name !== "AbortError") this.onTurn("error", e.message); });
  }
  async #answer(said) {
    if (this.pending) {
      if (YES.test(said)) return this.say(answerPending(this, true));
      if (NO.test(said)) return this.say(answerPending(this, false));
    }
    if (BYE.test(said)) { this.say("Goodbye."); return this.send({ type: "end" }); }
    // Anything other than yes leaves the notebook untouched.
    const dropped = this.pending; this.pending = null;
    const abort = (this.abort = new AbortController());
    const text = await this.brain.reply(this, said, abort.signal);
    if (!abort.signal.aborted) this.say((dropped ? "I did not save the last entry. " : "") + text);
  }
}
