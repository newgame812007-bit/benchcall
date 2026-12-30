import { createApp } from "./app.js";

const need = (k) => process.env[k] || (console.error(`Missing ${k}. See .env.example.`), process.exit(1));
const cfg = {
  publicUrl: need("PUBLIC_URL").replace(/\/$/, ""), accountSid: need("TWILIO_ACCOUNT_SID"), authToken: need("TWILIO_AUTH_TOKEN"),
  phoneNumber: need("TWILIO_PHONE_NUMBER"), secret: need("NOTEBOOK_SECRET"), anthropicKey: process.env.ANTHROPIC_API_KEY || "",
  model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5", dataDir: process.env.DATA_DIR || "./data",
  maxCallSeconds: Number(process.env.MAX_CALL_SECONDS || 900), logTurns: process.env.LOG_TURNS === "1",
};
const port = Number(process.env.PORT || 3000);
createApp(cfg).server.listen(port, () => console.log(`BenchCall on :${port}, ${cfg.anthropicKey ? cfg.model : "rules only, no model key"}`));
