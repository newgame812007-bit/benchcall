// Plays Twilio's part: signs the webhook, opens the socket, talks, hangs up.
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import WebSocket from "ws";
import { createApp } from "../src/app.js";

const quiet = { log() {}, warn() {}, error() {} }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function boot(extra = {}, fetchImpl) {
  const dataDir = extra.dataDir ?? fs.mkdtempSync(path.join(os.tmpdir(), "bench-"));
  const cfg = { publicUrl: "https://bench.test", accountSid: "AC1", authToken: "tok", phoneNumber: "+15550001", secret: "s3cret", anthropicKey: "", model: "m", maxCallSeconds: 60, ...extra, dataDir };
  const app = createApp(cfg, { fetchImpl: fetchImpl ?? (async () => { throw new Error("no network"); }), log: quiet });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  return { ...app, cfg, port: app.server.address().port };
}
async function voice(a, from = "+84900000001", token = "tok") {
  const p = { CallSid: "CA1", From: from, To: "+15550001" };
  const sig = crypto.createHmac("sha1", token).update("https://bench.test/voice" + Object.keys(p).sort().map((k) => k + p[k]).join("")).digest("base64");
  return fetch(`http://127.0.0.1:${a.port}/voice`, { method: "POST", headers: { "x-twilio-signature": sig, "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(p) });
}
async function dial(a, from) {
  const ticket = (await (await voice(a, from)).text()).match(/name="ticket" value="([^"]+)"/)[1];
  const ws = new WebSocket(`ws://127.0.0.1:${a.port}/relay`), got = [], waiting = [];
  ws.on("message", (d) => { const m = JSON.parse(d); waiting.length ? waiting.shift()(m) : got.push(m); });
  await new Promise((r) => ws.on("open", r));
  const send = (o) => ws.send(JSON.stringify(o));
  send({ type: "setup", sessionId: "VX1", callSid: "CA1", from, customParameters: { ticket } });
  const next = () => got.length ? Promise.resolve(got.shift()) : Promise.race([new Promise((r) => waiting.push(r)), wait(2000).then(() => { throw new Error("no reply"); })]);
  const ask = async (voicePrompt) => { send({ type: "prompt", voicePrompt, lang: "en-US", last: true }); return (await next()).token; };
  return { ws, send, next, ask, ticket };
}

test("a whole call: calculate, log with read-back, correct, read, hang up", async (t) => {
  const a = await boot(); t.after(a.close);
  const c = await dial(a);
  assert.match(await c.ask("Dilute 1000 ppm to 5 ppm in 50 milliliters."), /Take 250 microliters .* 50 milliliters.* 200 fold/);
  assert.match(await c.ask("Log sample twelve pH seven point two."), /I heard: sample 12 pH 7.2\. Shall I save it/);
  assert.equal(a.store.entries.length, 0, "nothing saved before yes");
  assert.equal(await c.ask("Yes."), "Saved as entry 1.");
  assert.match(await c.ask("Correct entry 1 to pH 7.4"), /corrects entry 1/);
  c.send({ type: "dtmf", digit: "1" }); assert.equal((await c.next()).token, "Saved as entry 2.");
  assert.match(await c.ask("Read my last 2 entries"), /Entry 1: sample 12 pH 7.2\. Entry 2: pH 7.4/);
  assert.match(await c.ask("Correct entry 9 to pH 1"), /no entry number 9/);
  assert.equal(await c.ask("Goodbye."), "Goodbye."); assert.equal((await c.next()).type, "end");
});
test("an entry that is not confirmed is dropped, and said so", async (t) => {
  const a = await boot(); t.after(a.close); const c = await dial(a);
  await c.ask("Log blank absorbance 0.003"); assert.match(await c.ask("No, that's wrong"), /Not saved/);
  await c.ask("Log blank absorbance 0.004"); assert.match(await c.ask("Average of 1, 2 and 3"), /did not save.*Mean 2/);
  assert.equal(await c.ask("yes") .then((s) => /Sorry/.test(s)), true); assert.equal(a.store.entries.length, 0);
});
test("split prompts are joined", async (t) => {
  const a = await boot(); t.after(a.close); const c = await dial(a);
  c.send({ type: "prompt", voicePrompt: "Average of 4 and", last: false }); assert.match(await c.ask("6"), /Mean 5/);
});
test("callers never see each other's notebook, and the number is not stored in it", async (t) => {
  const a = await boot(); t.after(a.close);
  const one = await dial(a, "+84900000001"); await one.ask("Log my secret result 42"); await one.ask("yes");
  const two = await dial(a, "+84900000002"); assert.equal(await two.ask("Read my last entry"), "Your notebook is empty.");
  assert.ok(!fs.readFileSync(path.join(a.cfg.dataDir, "notebook.jsonl"), "utf8").includes("849000"));
  const get = (k) => fetch(`http://127.0.0.1:${a.port}/notebook/${k}`);
  assert.match(await (await get(a.store.viewKey(a.store.owner("+84900000001")))).text(), /my secret result 42/);
  assert.equal((await get("0".repeat(32))).status, 404);
});
test("forged webhooks and sockets are refused; a ticket works once", async (t) => {
  const a = await boot(); t.after(a.close);
  assert.equal((await voice(a, "+1", "wrong")).status, 403);
  const c = await dial(a);
  const again = new WebSocket(`ws://127.0.0.1:${a.port}/relay`); await new Promise((r) => again.on("open", r));
  again.send(JSON.stringify({ type: "setup", customParameters: { ticket: c.ticket } }));
  assert.equal(await new Promise((r) => again.on("close", r)), 1008);
});
test("timer speaks during the call, phones back after it, and survives a restart", async (t) => {
  const calls = [], net = async (url, o) => { calls.push({ url, body: Object.fromEntries(o.body) }); return { ok: true, status: 201 }; };
  const a = await boot({}, net); const c = await dial(a);
  assert.match(await c.ask("Set a timer for 1 second for the vortex"), /Timer for vortex set/);
  assert.equal((await c.next()).token, "Time's up: vortex.");
  await c.ask("Set a timer for 1 second for the digestion"); c.ws.close(); await wait(1200);
  assert.equal(calls.length, 1); assert.equal(calls[0].body.To, "+84900000001"); assert.match(calls[0].body.Twiml, /Time&apos;s up: digestion/);
  const d = await dial(a); await d.ask("Set a timer for 1 second for the oven"); d.ws.close(); a.close();
  const b = await boot({ dataDir: a.cfg.dataDir }, net); t.after(b.close); await wait(1200);
  assert.equal(calls.length, 2); assert.match(calls[1].body.Twiml, /oven/); assert.equal(b.store.timers.size, 0);
});
test("model picks the tool, but the spoken numbers come from the code", async (t) => {
  const seen = [], net = async (_u, o) => { seen.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ content: [{ type: "text", text: "That's about 3 grams." }, { type: "tool_use", name: "weigh", input: { compound: "sodium chloride", concentration: 0.1, concentration_unit: "M", final_volume: 500, volume_unit: "mL" } }] }) }; };
  const a = await boot({ anthropicKey: "k" }, net); t.after(a.close); const c = await dial(a);
  const said = await c.ask("half a liter of decimolar saline please");
  assert.match(said, /Weigh 2.922 grams of sodium chloride/); assert.doesNotMatch(said, /about 3/);
  await c.ask("again"); assert.equal(seen[1].messages.length, 3);
});
test("model down: rules answer instead", async (t) => {
  const a = await boot({ anthropicKey: "k" }); t.after(a.close); const c = await dial(a);
  assert.match(await c.ask("Average of 4 and 6"), /Mean 5/); assert.match(await c.ask("tell me a joke"), /didn't get that/);
});
test("a number the model made up is never spoken", async (t) => {
  const net = async () => ({ ok: true, json: async () => ({ content: [{ type: "text", text: "You need about three grams." }] }) });
  const a = await boot({ anthropicKey: "k" }, net); t.after(a.close); const c = await dial(a);
  assert.doesNotMatch(await c.ask("some saline please"), /three|3/);
});
test("hidden numbers get separate notebooks and no call back", async (t) => {
  const calls = [], a = await boot({}, async () => { calls.push(1); return { ok: true }; }); t.after(a.close);
  const one = await dial(a, "anonymous"); await one.ask("Log private 42"); await one.ask("yes");
  assert.match(await one.ask("Set a timer for 1 second for the oven"), /Stay on the line/); one.ws.close();
  const two = await dial(a, "anonymous"); assert.equal(await two.ask("Read my last entry"), "Your notebook is empty.");
  await wait(1200); assert.equal(calls.length, 0);
});
