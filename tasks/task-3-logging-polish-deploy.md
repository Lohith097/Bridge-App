# Task 3 — Feeder/LC logging, Log screen with CSV export, Settings, ring tones polish, Netlify and Docker verification

## Files to upload into the new chat
- PROJECT.md
- DESIGN.md (sections 2, 3 and 5)
- HANDOFF.md (updated after Task 2)
- README.md
- this file
- the whole `src/` folder, plus Dockerfile, docker-compose.yml, nginx.conf, netlify.toml, package.json

## Exact goals and files to create or edit
Start the chat with: "Follow tasks/task-3. Write complete files and fix anything broken from earlier tasks, listing each fix."

1. `src/core/logStore.js`: entries `{id, substation, feeder, status, time (ISO), callParticipants, loggedBy: 'voice'|'tap'|'skipped'}`.
   Methods: `add, list, latestByFeeder, clear, toCSV`. localStorage with try/catch fallback to memory.
2. Post-call flow in the orchestrator (the LOGGING state from DESIGN.md section 3): after the last call ends, Bridge asks "Which feeder?",
   then "Tripped, Under LC, or Charged?", then reads back "Logging Dommasandra, F 2, Under LC. Say yes to save." Save only after Yes.
   Substation defaults to the substation label of the operator that was on the call. Remember the last feeder per substation and offer
   "Same as F 2? Say yes or say the feeder." Every step has on-screen buttons (feeder number pad 1 to 20, three status buttons, Yes/No/Skip).
   Skipped entries are saved with `loggedBy: 'skipped'` so gaps are visible.
3. `src/screens/Log.jsx`: latest status per feeder cards, history list, filter by status, Export CSV (download via Blob, file name
   `bridge-log-YYYY-MM-DD.csv`, columns: time, substation, feeder, status, loggedBy), Clear log with confirm, manual Add Entry for corrections.
4. `src/screens/Settings.jsx`: every setting in DESIGN.md section 2, stored in localStorage and applied live (auto merge, ring timeout,
   speech language, voice replies, volume, simulation mode and behaviour, reset demo data). Add an About block with the version and the honest
   "simulation" explanation.
5. Tones polish: ringing tone loops while RINGING and stops on answer; connect, merge, error and saved tones are in place; tones duck while Bridge speaks;
   respect volume and voice-replies settings.
6. Screen Wake Lock while a call is active (with feature detection).
7. Edge cases: page refresh mid-call resets safely to IDLE; double taps on the mic do not start two recognisers; speech and mic never overlap.
8. `README.md`: update with real screenshots placeholders, the exact sample commands that actually passed in testing, and the Settings guide.
9. Deployment checks:
   - Docker: `docker compose up --build` from a clean clone, with `docker system prune` first if possible.
   - Netlify: connect the repo (build `npm run build`, publish `dist`), confirm HTTPS, open on a phone in Chrome, tap the mic, confirm it asks for permission and works.
   - Confirm no login, no env vars needed, and that the Netlify site shows the real app at the root URL.
10. Code quality pass: remove dead code and console logs, add short comments for non-obvious logic, make sure `src/core` plus `src/voice` is comfortably over 300 original lines.

## Verification steps
1. `npm test` passes (all earlier tests plus a logStore test for add, latestByFeeder and CSV output).
2. Full flow in the browser: call Operator 1, merge with Lineman 1, hang up, log "F 2" and "Under LC", confirm the Log screen and CSV file content.
3. Log a second status for the same feeder and confirm the latest card changes and history keeps both.
4. Say a wrong feeder, then "No" at the read-back, and confirm nothing was saved.
5. Reload the page: contacts, settings and log persist.
6. `docker compose up --build` on a clean clone shows the real app on http://localhost:3000.
7. Netlify link opens on a phone with no login, and voice works over HTTPS.
8. Search the repo for keys and secrets: none. The app starts with no `.env`.

## Handoff instructions
Update HANDOFF.md: mark Task 3 done, paste the final file list with line counts, the Netlify URL, the Docker verification note (date, OS, Docker version),
the voice phrases tested on a real phone, and all known issues. Push to the public GitHub repo. Next: Task 5 (optional live calls) if there is time,
otherwise Task 4. Upload PROJECT.md, DESIGN.md, HANDOFF.md, README.md and the next task file.
