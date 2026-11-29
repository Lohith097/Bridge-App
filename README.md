# Bridge — voice-first call, merge and feeder logging for BESCOM section engineers

Bridge lets a power-distribution engineer who is riding a bike in the rain run the whole fault-restoration call routine by voice:
call a lineman, call a substation operator (with a backup if nobody answers), merge them, and log the feeder status afterwards.
It is built for the "Voice-first for India" theme, with Indian English, Hinglish and Kannada commands.

Bridge does no switching. It only helps people talk. The human confirmation stays with the engineer.

## Run it (one command)
```
docker compose up
```
Open http://localhost:3000. The real app loads straight away. No API keys and no `.env` file are needed.
Use **Chrome** (voice recognition needs it). Allow the microphone when asked.

Without Docker: `npm install && npm run dev`, then open the printed local address.

## Live demo
(Netlify link here, no login.) Open it in Chrome on a phone for the real mobile experience.

## What this v1 is, honestly
A browser cannot hold or merge SIM calls. So this prototype runs in **Simulation mode** by default: ringing, answering,
no-answer, hold and merge are faked so the full voice flow can be shown anywhere. The production product is a native Android app,
set as the default Phone app, using the Telecom API (see the pitch deck, Launch plan).
(If Live mode is built: two or three phones can also make real browser-to-browser voice calls with a client-side merge. See "Live mode".)

## Simulation mode guide
Settings, then Simulation mode (ON by default). Choose a behaviour:
- Always answer: every call is answered after about 3 seconds
- Random no-answer: some calls are not answered, so you can see the backup operator
- First operator never answers: Operator 1 always times out, Bridge tries Operator 2

## Try it (sample commands)
Tap the big microphone, then say:

| Say | What happens |
|---|---|
| "Auto call Operator 1" | Bridge: "Calling Operator 1, Dommasandra. Say yes to call." |
| "Yes" / "Haan" / "Houdu" | Dials. "Operator 1 connected." |
| "No" / "Cancel" / "Beda" | "Cancelled." Nothing is dialled. |
| "Auto call Lineman 1", then "Auto call Operator 1" | Lineman is held, operator is called |
| "Merge" / "Merge madi" | "Merged. Lineman 1 and Operator 1 are on the line." |
| "Add Lineman 2" / "Drop Lineman 2" | Changes who is on the call |
| "Operator ondu ge call madi" | Kannada-mixed command for Operator 1 |
| "Operator ek ko lagao" | Hinglish command for Operator 1 |
| "Hang up" | Ends the call. Bridge asks "Which feeder?" |
| "F 2", then "Under LC", then "Yes" | Saves Dommasandra, F 2, Under LC, with the time |

If voice fails (noise, accent, no mic), large buttons appear for every step.

## Screens
Home (giant mic, status, call list), Contacts (8 numbered slots), Log (latest status per feeder, history, CSV export), Settings.

## Tech
Vite, React, plain CSS, Web Speech API (recognition and synthesis), Web Audio tones, localStorage, Vitest. No backend.
The state machine and command parser are pure functions with unit tests: `npm test`.

## Third-party dependencies and limits
- Chrome's speech recognition sends audio to Google's speech service, so voice needs internet and Chrome.
- (Live mode) PeerJS public broker for signalling and Google STUN servers. Free, no key, but no uptime guarantee.
- Netlify for the optional hosted demo.

## Project layout
See PROJECT.md and DESIGN.md.

## Safety notes
Never dials without a spoken or tapped Yes. Reads back every slot and feeder. Does no switching. All data stays in the browser (localStorage).

## Licence
(Choose one, for example MIT.)
