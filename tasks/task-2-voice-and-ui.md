# Task 2 — Voice recognition and synthesis, multilingual parser, fallbacks, Home and Contacts screens

## Files to upload into the new chat
- PROJECT.md
- DESIGN.md (sections 2, 4, 5 and 6 matter most)
- HANDOFF.md (updated after Task 1)
- this file
- the current `src/core/` folder (stateMachine.js, orchestrator.js, callEngine.js, simEngine.js, contactsStore.js, states.js)
- `package.json`, `src/App.jsx`, `src/main.jsx`

## Exact goals and files to create or edit
Start the chat with: "Follow tasks/task-2. Write complete files. Keep the state machine unchanged unless a bug needs fixing, and tell me if so."

1. `src/voice/lexicon.js`: all word tables from DESIGN.md section 4 (intents, roles, numbers, feeder and status words), including
   Devanagari and Kannada-script tokens.
2. `src/voice/commandParser.js`: `parseCommand(transcript, ctx)` per DESIGN.md section 4. Includes normalisation, number-word conversion,
   Levenshtein fuzzy match, role and number slot detection, feeder parsing (F 2, feeder two), status parsing, score formula, disambiguation
   results, and context rules (YES/NO only when a confirmation is pending, MERGE only when two calls exist).
3. `src/voice/commandParser.test.js`: at least 30 utterances from DESIGN.md plus noisy and ambiguous ones. Include a test that "call operator
   for" returns a disambiguation, and that a bare "call operator" returns an `ask` result.
4. `src/voice/recognizer.js`: SpeechRecognition wrapper (`webkitSpeechRecognition` fallback). Options: language, interim results off,
   maxAlternatives 3. Events: result (transcript, confidence, alternatives), error (type), end. Auto-restart up to 3 times. Language
   rotation en-IN, hi-IN, kn-IN driven by the fallback policy. Feature detection with a clear "unsupported" status.
5. `src/voice/speaker.js`: speechSynthesis wrapper with a queue, cancel-before-speak, voice choice (prefer en-IN, then hi-IN), rate 0.95,
   volume from Settings, and a callback when speech ends (so the mic does not hear Bridge speaking: do not start listening until speech ends).
6. `src/voice/fallback.js`: the policy table in DESIGN.md section 6 as code: failCount tracking, buttons-only mode, language rotation,
   mic permission and offline banners. Pure where possible, with tests.
7. `src/audio/tones.js`: all tones from DESIGN.md section 5 using Web Audio (create the AudioContext only after the first user tap).
8. Wire the orchestrator: mic tap, then recognise, then parse, then dispatch events, then run effects (speak, tone, dial). Silence timer of 8 s in CONFIRMING.
9. Components: MicButton, StatusBar, CallList, ConfirmBar, ButtonPad (DESIGN.md section 2).
10. Screens: Home and Contacts (full), with a bottom tab bar. Log and Settings can be stub pages for now.
11. `styles.css`: high-contrast mobile-first theme from DESIGN.md. Minimum 18 px text, 64 px buttons, 96 px confirm buttons.

## Verification steps
1. `npm test` passes, with parser and fallback tests included.
2. Chrome desktop at http://localhost:5173 (or the Docker app on port 3000): tap the mic and say "Auto call Operator 1", then "Yes", and watch
   the full simulated flow with spoken replies.
3. Test each fallback by hand: stay silent (Sorry, say again), mumble twice (buttons-only mode), say "No", say nothing for 8 s in the
   confirmation, deny the mic permission (banner and buttons).
4. Test Hinglish ("operator ek ko lagao") and Kanglish ("operator ondu ge call madi", "houdu", "merge madi") at least twice each, and note which pass.
5. Test the First-operator-never-answers behaviour: Bridge falls back to Operator 2 with spoken text.
6. Open in Chrome DevTools device mode at 390 px width and check layout and tap target sizes.
7. Confirm that Bridge never starts listening while it is speaking.

## Handoff instructions
Update HANDOFF.md: mark Task 2 done, list new files with line counts, paste the signatures of `parseCommand`, recognizer, speaker and fallback,
list which spoken phrases passed and failed in your manual test (be honest), and note any known issues (for example "kn-IN returns Kannada
script, handled"). Commit. Next chat: Task 3, upload PROJECT.md, DESIGN.md, HANDOFF.md, the task-3 file, and the whole `src/` folder.
