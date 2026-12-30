import http from "node:http";
import crypto from "node:crypto";
import { WebSocketServer } from "ws";
import { Store } from "./store.js";
import { Timers } from "./timers.js";
import { Brain } from "./brain.js";
import { Session } from "./session.js";

const xml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);
// Withheld numbers arrive as words or as +266696687 ("anonymous" on a keypad). They must not share a notebook.
const known = (from) => /^\+[1-9]\d{7,14}$/.test(from ?? "") && from !== "+266696687";
const GUEST = "BenchCall here. Your number is hidden, so this notebook lasts for this call only, and I can't call you back. What do you need?";
const GREETING = "BenchCall here. Everything I log, I read back first. What do you need?";
const HINTS = "ppm,ppb,molar,millimolar,micromolar,milliliters,microliters,dilute,stock,standard,recovery,digestion,EDTA,Tris,HPLC,ICP,pH,RSD";

// https://www.twilio.com/docs/usage/security#validating-requests
export function validSignature(authToken, url, params, given) {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const want = Buffer.from(crypto.createHmac("sha1", authToken).update(data).digest("base64")), got = Buffer.from(String(given ?? ""));
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

export function createApp(cfg, { fetchImpl = fetch, log = console } = {}) {
  const store = new Store(cfg.dataDir, cfg.secret);
  const brain = new Brain({ apiKey: cfg.anthropicKey, model: cfg.model, fetchImpl, log });
  const live = new Set(), tickets = new Map();

  const twiml = (phone, greeting) => {
    const ticket = crypto.randomUUID();
    for (const [k, v] of tickets) if (v.until < Date.now()) tickets.delete(k);
    tickets.set(ticket, { phone, until: Date.now() + 120_000 });
    const ws = cfg.publicUrl.replace(/^http/, "ws") + "/relay";
    return `<?xml version="1.0" encoding="UTF-8"?><Response><Connect><ConversationRelay url="${xml(ws)}" welcomeGreeting="${xml(greeting)}" language="en-US" dtmfDetection="true" interruptible="any" hints="${xml(HINTS)}"><Parameter name="ticket" value="${ticket}"/></ConversationRelay></Connect></Response>`;
  };
  const timers = new Timers(store, {
    log,
    onLive: (t) => { const s = [...live].find((x) => x.owner === t.owner); s?.announce(t); return Boolean(s); },
    callBack: async (t) => {
      if (!known(t.phone)) return;
      const r = await fetchImpl(`https://api.twilio.com/2010-04-01/Accounts/${cfg.accountSid}/Calls.json`, {
        method: "POST",
        headers: { authorization: "Basic " + Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString("base64"), "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ To: t.phone, From: cfg.phoneNumber, Twiml: twiml(t.phone, `BenchCall here. Time's up: ${t.label}. Do you need anything else?`), TimeLimit: String(cfg.maxCallSeconds) }),
      });
      if (!r.ok) throw new Error(`Twilio HTTP ${r.status}`);
    },
  });

  const page = (owner) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>BenchCall notebook</title>
<style>body{font:16px/1.5 system-ui;margin:2rem auto;max-width:44rem;padding:0 1rem;color:#17211d;background:#fbfcfa}li{padding:.7rem 0;border-bottom:1px solid #dfe5e0;list-style:none}ul{padding:0}time{color:#5b6b63;font-size:.85rem}b{font-variant-numeric:tabular-nums}</style>
<h1>Notebook</h1><ul>${store.list(owner).map((e) => `<li><b>${e.n}.</b> ${xml(e.text)}${e.corrects ? ` <em>(corrects entry ${e.corrects})</em>` : ""}<br><time>${xml(e.at)}</time></li>`).join("") || "<li>No entries yet.</li>"}</ul>`;

  const server = http.createServer(async (req, res) => {
    const end = (code, type, body) => { res.writeHead(code, { "content-type": type, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store" }); res.end(body); };
    try {
      const url = new URL(req.url, "http://x");
      if (req.method === "GET" && url.pathname === "/health") return end(200, "application/json", '{"ok":true}');
      if (req.method === "GET" && url.pathname.startsWith("/notebook/")) {
        const owner = store.ownerByViewKey(url.pathname.slice(10));
        return owner ? end(200, "text/html; charset=utf-8", page(owner)) : end(404, "text/plain", "Not found");
      }
      if (req.method === "POST" && url.pathname === "/voice") {
        let body = "";
        for await (const c of req) { body += c; if (body.length > 20_000) return end(413, "text/plain", "Too large"); }
        const p = Object.fromEntries(new URLSearchParams(body));
        if (!validSignature(cfg.authToken, cfg.publicUrl + req.url, p, req.headers["x-twilio-signature"])) return end(403, "text/plain", "Forbidden");
        return end(200, "text/xml", known(p.From) ? twiml(p.From, GREETING) : twiml("guest:" + crypto.randomUUID(), GUEST));
      }
      end(404, "text/plain", "Not found");
    } catch (e) { log.error(e); if (!res.headersSent) end(500, "text/plain", "Error"); }
  });

  const wss = new WebSocketServer({ server, path: "/relay", maxPayload: 64 * 1024 });
  wss.on("connection", (ws) => {
    let session = null;
    const giveUp = setTimeout(() => { if (!session) ws.close(1008); }, 10_000);
    const tooLong = setTimeout(() => ws.close(1000), cfg.maxCallSeconds * 1000);
    ws.on("message", (raw) => {
      let m; try { m = JSON.parse(raw); } catch { return ws.close(1003); }
      if (!session) {
        const t = m.type === "setup" && tickets.get(m.customParameters?.ticket);
        if (!t || t.until < Date.now()) return ws.close(1008);
        tickets.delete(m.customParameters.ticket);
        session = new Session({ ws, phone: t.phone, store, timers, brain, onTurn: (who, text) => cfg.logTurns && log.log(`${who}: ${text}`) });
        return void live.add(session);
      }
      session.handle(m);
    });
    ws.on("error", (e) => log.warn("socket:", e.message));
    ws.on("close", () => { clearTimeout(giveUp); clearTimeout(tooLong); if (session) { session.abort?.abort(); live.delete(session); } });
  });
  return { server, store, timers, close: () => { timers.stop(); for (const c of wss.clients) c.terminate(); wss.close(); server.close(); } };
}
