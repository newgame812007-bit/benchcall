# BenchCall

**A phone line for people whose hands are busy in the lab.**

At the bench you wear gloves. The calculator, the notebook and the timer all want bare fingers. BenchCall needs none: ring the number, put the phone on speaker, and talk.

> **You:** How do I get 50 mL of 5 ppm from a one thousand ppm stock?
> **BenchCall:** Take 250 microliters of stock and bring it up to 50 milliliters. That is a 200 fold dilution.
>
> **You:** Log sample twelve, pH seven point two.
> **BenchCall:** I heard: sample 12, pH 7.2. Shall I save it?

## What it does

- **Calculates:** dilutions, mass to weigh (hydrates and purity included), calibration standards, mean / SD / RSD, spike recovery.
- **Keeps a notebook:** every entry is read back and saved only after "yes" (or pressing 1). Entries are never edited: a correction is a new entry that points to the old one.
- **Runs timers that find you:** if you have hung up when the time is up, BenchCall phones you back.

## Design choices

- **The model never does arithmetic.** It only picks a function and fills in its arguments. `src/chem.js` calculates, and that sentence is spoken as written, so a model cannot change a number on the way out. A reply that contains a number no tool produced is thrown away. The model can still mishear an argument, so listen to the amounts it repeats.
- **It works without a model.** `src/rules.js` understands common phrasings. It is also the fallback when the model is slow or down.
- **It asks instead of guessing** when a unit or compound is missing.
- **Private by default.** Webhooks need a valid Twilio signature, and each call gets a one-time ticket for its socket. Notebooks are filed under a keyed hash of the caller's number. The number itself is written to disk only with a running timer, because it is needed for the call back.

## Twilio products

[ConversationRelay](https://www.twilio.com/docs/voice/conversationrelay) handles speech recognition, speech and interruptions; the REST Calls API places timer call backs.

```
caller ── Twilio ── POST /voice ──> TwiML <ConversationRelay>
                └── WebSocket /relay ──> session ──> model or rules ──> tools (chem, notebook, timers)
timer ends, nobody on the line ──> Twilio Calls API ──> caller's phone rings
```

## Try it without a phone

Needs Node.js 20 or newer.

```
npm install
npm test
npm run call < sim/demo.txt    # a scripted call
npm run call                   # type your own
```

## Run it on a real number

1. In the Twilio Console, accept the Predictive and Generative AI/ML Features Addendum (ConversationRelay needs it) and get a voice number.
2. Copy `.env.example` to `.env` and fill it in. `PUBLIC_URL` must be a public https address that reaches this server.
3. `npm start`
4. Set the number's "A call comes in" webhook to `PUBLIC_URL/voice`, method POST.

## Limits

- English only. Speech recognition can mishear numbers, which is why entries are read back. Check a calculation before you rely on it.
- It has no way to know how your method, glassware or regulations differ. It is not a validated GLP or ISO 17025 system.
- The caller's number is the only key to a notebook by phone, and caller ID can be faked. Do not log anything confidential.
- A timer call back is tried once.
- It is not an emergency line.

## AI disclosure

Written with help from an AI assistant (Claude). At run time, BenchCall can use Claude to understand the caller.

MIT licence.
