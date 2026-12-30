// Talk to BenchCall by typing, no phone or accounts needed:  npm run call
// Pipe lines in for a scripted call:  npm run call < sim/demo.txt
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import WebSocket from "ws";
import { createApp } from "../src/app.js";

const app = createApp({ publicUrl: "https://local", accountSid: "AC", authToken: "t", phoneNumber: "+1", secret: "local", anthropicKey: process.env.ANTHROPIC_API_KEY || "",
  model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5", maxCallSeconds: 3600, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "benchcall-")) });
await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
const port = app.server.address().port, p = { From: "+15550100" };
const sig = crypto.createHmac("sha1", "t").update("https://local/voiceFrom" + p.From).digest("base64");
const twiml = await (await fetch(`http://127.0.0.1:${port}/voice`, { method: "POST", headers: { "x-twilio-signature": sig }, body: new URLSearchParams(p) })).text();
console.log("BenchCall:", twiml.match(/welcomeGreeting="([^"]+)"/)[1].replace(/&apos;/g, "'"));
const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`);
await new Promise((r) => ws.on("open", r));
ws.send(JSON.stringify({ type: "setup", customParameters: { ticket: twiml.match(/ticket" value="([^"]+)/)[1] } }));
let answered = () => {};
ws.on("message", (d) => { const m = JSON.parse(d); if (m.type === "text") console.log("BenchCall:", m.token); if (m.type === "end") { app.close(); process.exit(0); } answered(); });
for await (const line of readline.createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  if (!process.stdin.isTTY) console.log("You:", line);
  const done = new Promise((r) => (answered = r));
  ws.send(JSON.stringify({ type: "prompt", voicePrompt: line, last: true })); await done;
}
app.close(); process.exit(0);
