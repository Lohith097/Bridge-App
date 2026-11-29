# HANDOFF.md — running progress log

## Project
- Name: Bridge (Round 2, theme: Public infrastructure and civic services)
- Deadline: Mon 30 Nov 11:59 PM IST
- Repo URL: (fill in)
- Netlify URL: (fill in)
- YouTube URL: (fill in)

## Task status
| Task | Status | Date | Notes |
|---|---|---|---|
| 1 Setup and state | done (with 3 checks still open, see "What is tested") | 29 Nov | No network in the build sandbox, so no package-lock.json yet |
| 2 Voice and UI | todo | | |
| 3 Logging, polish, deploy | todo | | |
| 5 Live calls (optional) | todo | | |
| 4 Deck and demo | todo | | |

## Files that exist (lines)
```
   24 src/styles.css          75 src/core/states.js          85 src/App.jsx
    6 src/main.jsx           524 src/core/stateMachine.js   152 src/core/orchestrator.js
   33 src/core/callEngine.js 125 src/core/simEngine.js       91 src/core/contactsStore.js
  406 src/core/stateMachine.test.js   195 src/core/engines.test.js
```
Plus Dockerfile, docker-compose.yml, nginx.conf, netlify.toml, .env.example, .dockerignore, .gitignore, package.json, vite.config.js, index.html (Docker/Netlify files copied exactly from PROJECT.md).

## Interfaces other tasks depend on
- `transition(state, event, ctx) -> { state, ctx, effects }`; also exports `createContext(overrides)`, `statusText(state, ctx)`, `slotName(id)`.
  Events are objects `{ type, ...payload }` (payloads documented at the top of `states.js`). `VOICE_COMMAND { intent, slot?, feeder?, status? }` routes every intent
  (YES, NO, MERGE, HOLD, RESUME, ADD, DROP, HANGUP, RETRY, CANCEL, SKIP, FEEDER, STATUS) to the matching event, so the parser only has to emit intents.
  Statuses are `'tripped' | 'underLC' | 'charged'`; feeder is a number or "F 2".
  Effects: speak{text} tone{name} dial{slot,authorizedBy} hangup{callId} hold{callId} resume{callId} merge saveLog{entry} timer{name,ms} clearTimer{name}.
  Tone names used: connected, merged, error, saved, notUnderstood, ring. saveLog entry: `{ substation, feeder, status, notLogged }`.
- CallEngine: `on(name, h) -> off`, `dial(slotId) -> callId`, `hangup`, `hold`, `resume`, `merge`, `participants() -> [{callId, slotId, state}]`, `mode`.
  `createEngine('simulation', opts)`; opts: behaviour, ringDelayMs, answerDelayMs (3000), noAnswerDelayMs, noAnswerChance, random, setTimer, clearTimer.
  Sim-only extras: `setBehaviour`, `getBehaviour`, `simulateRemoteHangup`, `destroy`. Behaviours in `SIM_BEHAVIOURS`.
- contactsStore: `createContactsStore({storage})`, default instance `contactsStore`: `getAll, get(id), update(id, patch), reset(), toContext()`.
- Orchestrator: `createOrchestrator({engine, contacts, speaker, tones, saveLog, settings, timers})` -> `dispatch(event), getSnapshot(), subscribe(fn), updateSettings(patch), destroy()`.
  Snapshot: `{ state, ctx, status, calls, activity }`. Speaker `{speak, cancel}` and tones `{play(name)}` are stubs until Task 2.
- logStore: not built yet (Task 3). Orchestrator takes a `saveLog(entry)` callback for now.

## What is tested
- Tests: 55 written (42 state machine, 13 engine/contacts/orchestrator). **Result: 55 passed, 0 failed, run with a temporary minimal Vitest shim**, because the build sandbox had no network. The shim was deleted afterwards.
- **STILL TO DO on a machine with internet, in this order:**
  1. `npm install` (creates `package-lock.json`, which `npm ci` in the Dockerfile requires; commit it)
  2. `npm test` with real Vitest, then `npm run build`
  3. `docker compose up --build`, open http://localhost:3000, run the debug flow
- `grep -r "sk-" .` found nothing.
- `App.jsx` has not been executed in a browser.

## Debug flow for step 4 of the verification
Merge needs two calls: Call Lineman 1 -> Yes -> wait ~3 s -> Call Operator 1 -> Yes -> wait ~3 s -> Merge -> Hang up -> (logging buttons appear).
Operator 1 has Operator 2 as backup, so its confirmation also says the backup will be tried.

## Known issues and decisions (deviations from DESIGN.md)
- Added events RETRY and CANCEL (DESIGN mentions "retry or cancel" in ERROR but lists no events), and effects `resume` and `clearTimer`.
- Ring timeout is a machine `timer` effect. The orchestrator fires REMOTE_NO_ANSWER when it expires. The sim engine never times out calls itself.
- Backup dialling carries `authorizedBy: 'yes-chain'`. It happens only if the original confirmation spoke the backup ("If no answer I will try Operator 2").
- Cancelling an ERROR after a failed second call resumes the held first call. Cancel in a conference returns to MERGED.
- DROP and ADD work in any state with calls (DESIGN lists MERGED only). Hanging up a call that never connected goes to IDLE, not LOGGING.
- Substation in a log entry = label of the first connected operator (so a backup that answered is what gets logged).
- Bug found by the "no dial from any state" fuzz test: RESUME with nothing held crashed. Fixed.

## Next task
Task 2 (voice + screens). Upload PROJECT.md, DESIGN.md, HANDOFF.md, the task-2 file and the zipped `src/core`. Start by doing the three open checks above.

## Line count check (needs 300+ original lines in core voice flow)
- src/core (non-test): 1000   src/voice: 0 (Task 2)   total: 1000
