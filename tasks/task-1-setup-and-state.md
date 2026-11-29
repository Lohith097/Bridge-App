# Task 1 — Project scaffold, Docker, state machine, simulation engine, contacts store

## Files to upload into the new chat
- PROJECT.md
- DESIGN.md (sections 1, 2 and 3 matter most)
- HANDOFF.md (blank template is fine for the first task)
- this file

## Exact goals and files to create
Start the chat with: "Follow tasks/task-1. Create the full files, no placeholders. Do not build voice or screens yet."

1. Scaffold Vite + React (JavaScript). `package.json` scripts: dev, build, preview, test (vitest). Commit-ready `package-lock.json` (run `npm install`).
2. Create exactly as written in PROJECT.md: `Dockerfile`, `docker-compose.yml` (port 3000:3000), `nginx.conf`, `netlify.toml`, `.env.example`,
   `.dockerignore` (node_modules, dist, .git), `.gitignore`.
3. `src/core/states.js`: constants for the 8 states and all events listed in DESIGN.md section 3.
4. `src/core/stateMachine.js`: a pure `transition(state, event, ctx)` returning `{ state, ctx, effects }`. Effects are plain objects
   such as `{type:'speak', text}`, `{type:'tone', name}`, `{type:'dial', slot}`, `{type:'hangup', callId}`, `{type:'hold', callId}`,
   `{type:'merge'}`, `{type:'saveLog', entry}`, `{type:'timer', name, ms}`. Implement every row of the transition table, including
   backup dialling, holding the current call, auto merge, ADD and DROP, and the LOGGING sub-steps (feeder, status, confirm).
   Enforce: no `dial` effect is ever produced except from CONFIRMING plus YES.
5. `src/core/stateMachine.test.js`: at least 25 tests: happy path, NO, confirm timeout, no answer with backup, no answer on both, call while connected,
   merge, auto merge, add, drop, hangup into logging, log confirm yes and no, log skip, two recognition failures, error and reset,
   and a test that proves nothing dials without YES.
6. `src/core/callEngine.js`: document and export the CallEngine interface:
   ```
   engine.on(eventName, handler)   // 'ringing' 'answered' 'noAnswer' 'busy' 'ended' 'held' 'resumed' 'merged' 'error'
   engine.dial(slotId) -> callId
   engine.hangup(callId)
   engine.hold(callId)
   engine.resume(callId)
   engine.merge()
   engine.participants() -> [{callId, slotId, state}]
   engine.mode                     // 'simulation' or 'live'
   ```
   Add `createEngine(mode, options)`; only simulation exists now.
7. `src/core/simEngine.js`: implements the interface with timers. Behaviours: alwaysAnswer (answers after 3 s), randomNoAnswer (30%),
   firstOperatorNeverAnswers (Operator 1 never answers, so the ring timeout fires). Time values must be injectable so tests run fast.
8. `src/core/contactsStore.js`: 8 fixed slots (operator1-4, lineman1-4), each `{id, label, phone, backupId}`, seeded demo data (fake numbers),
   `getAll, get, update, reset`, persisted in localStorage with try/catch fallback to memory.
9. `src/core/orchestrator.js` (skeleton): holds machine state, runs effects, subscribes to engine events, exposes `dispatch(event)` and a subscribe API
   for React. Speech and tones are injected dependencies (stubs for now).
10. Minimal `App.jsx` that shows the current state name and a few debug buttons (Call Operator 1, Yes, No, Merge, Hang up) so the flow
    can be checked in a browser. Real UI comes in Task 2.

## Verification steps
1. `npm test` passes, with the test count shown.
2. `npm run build` succeeds.
3. `docker compose up --build`, then open http://localhost:3000 and see the Bridge debug page (not an nginx default page).
4. Use the debug buttons: Call Operator 1, Yes, wait for answer, Merge, Hang up. Confirm the state names change as per the table.
5. `grep -r "sk-" .` and look for any key. There should be none. App works with no `.env`.
6. `find src -type f | xargs wc -l` and record counts.

## Handoff instructions
Update HANDOFF.md: mark Task 1 done, paste the file list with line counts, paste the exact signatures of `transition`, the CallEngine interface,
the contactsStore API and the orchestrator API, paste the `npm test` summary, and list any deviations from DESIGN.md.
Commit to git. Next chat: Task 2, upload PROJECT.md, DESIGN.md, HANDOFF.md and task-2 file, plus the zipped `src/core` folder.
