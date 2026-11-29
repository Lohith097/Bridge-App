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
| 1 Setup and state | done | 29 Nov | |
| 2 Voice and UI | built; automated tests pass (shim); manual browser checks NOT done yet | 29 Nov | See "Manual test checklist" |
| 3 Logging, polish, deploy | todo | | |
| 5 Live calls (optional) | todo | | |
| 4 Deck and demo | todo | | |

## Files that exist (lines, from `find src -type f | xargs wc -l`)
Task 1 (unchanged unless noted): core/states 75, stateMachine 524 (unchanged), callEngine 33, simEngine 125, contactsStore 91, orchestrator 157 (added `restartTimer`), tests 406 + 195.
Task 2 new:
```
 68 voice/lexicon.js            307 voice/commandParser.js      205 voice/commandParser.test.js
 58 voice/fallback.js            65 voice/fallback.test.js       95 voice/recognizer.js     101 voice/recognizer.test.js
100 voice/speaker.js             93 voice/speaker.test.js       238 voice/voiceController.js 225 voice/voiceController.test.js
 97 audio/tones.js               63 audio/tones.test.js          51 core/settingsStore.js     50 runtime.js
 35 App.jsx   63 screens/Home.jsx   65 screens/Contacts.jsx   31 screens/Log.jsx (stub)   54 screens/Settings.jsx (partial)
  9 components/StatusBar.jsx   26 MicButton.jsx   9 ConfirmBar.jsx   44 CallList.jsx   52 ButtonPad.jsx   84 styles.css
```

## Interfaces other tasks depend on
- `transition(state, event, ctx) -> { state, ctx, effects }`, `createContext`, `statusText`, `slotName` (Task 1, unchanged). Effects: speak, tone, dial{slot,authorizedBy}, hangup, hold, resume, merge, saveLog{entry}, timer, clearTimer.
- CallEngine, contactsStore: unchanged from Task 1.
- Orchestrator: `createOrchestrator({engine, contacts, speaker, tones, saveLog, settings, timers})` -> `dispatch, getSnapshot, subscribe, restartTimer(name, ms), updateSettings, destroy`.
- `parseCommand(transcript, ctx) -> { kind, intent, slot, feeder, status, confidence, alternatives, heard, reason?, question?, followUp? }`
  kind = 'command' | 'ask' | 'disambiguate' | 'blocked' | 'unknown'. ctx = `{ state, liveCalls, logStep, confirmPending, confidence, followUp }`.
  Also exported: `parseAlternatives(alts, ctx)`, `contextFromSnapshot(snap, extra)`, `normalize`, `levenshtein`.
- `createRecognizer({Impl?, maxRestarts?, maxAlternatives?})`: `supported, on('start'|'result'|'error'|'end', fn) -> off, start(lang) -> bool, stop(), abort(), isActive(), getLanguage(), status()`.
  result = `{ transcript, confidence, alternatives:[{transcript, confidence}] }`, error = `{ type }`.
- `createSpeaker({getVolume, synth?, Utterance?, rate?})`: `supported, speak(text), cancel(), isSpeaking(), onSpeakingChange(fn(bool)) -> off, setEnabled(bool), setVolume(0..1)`; `chooseVoice(voices)`.
  Lines spoken in the same tick are queued; a line from a later tick cancels the current one.
- fallback.js (pure): `initialFallback()`, `recordFailure(fb, {type, heard?}, languageSetting) -> {fb, line, buttons, rotated}`, `recordSuccess(fb)`, `classifyError(type)`, `languageFor(fb, setting)`, `shouldRestart(n)`, `LANGS`, `BANNERS`.
- `createTones({getVolume, AudioContextCtor?})`: `unlock(), play(name), stopRing(), isRinging(), duck(bool)`. Names: listenStart, heard, notUnderstood, ring, connected, merged, error, saved.
- `createVoiceController({orchestrator, recognizer, speaker, tones, getSettings})`: `tapMic(), press(event), getSnapshot() -> {mic, heard, banner, buttonsOnly, language, supported}, subscribe, destroy`.
- `createSettingsStore()`: `get, set(patch), reset, subscribe`. Keys: autoMerge, ringTimeoutSec, language, voiceReplies, volume, simulationMode, simBehaviour.
- `runtime.js` exports the live singletons: settings, orchestrator, recognizer, voice, contacts, logs (in-memory stub until Task 3's logStore), engineMode.

## What is tested
- Automated: 141 tests in 8 files, **all passing under a temporary Vitest shim** (sandbox has no network). Real `npm test` still needs to be run by you.
  stateMachine 42, engines/contacts/orchestrator 13, commandParser 45, fallback 10, recognizer 7, speaker 7, tones 4, voiceController 13.
- All JSX compiled and all imports resolved with esbuild (React external). Not executed in a browser. `grep -r "sk-"` found nothing.
- **Manual checks: none done by me (no browser here).** See the checklist below; please record real results in this file.

## Manual test checklist (Chrome, http://localhost:5173 or the Docker app on port 3000)
1. Tap mic, say "Auto call Operator 1" -> hear "Calling Operator 1, Dommasandra...", then say "Yes" without tapping (it listens by itself) -> ring tone, then "Operator 1 connected."
2. Silence -> "Sorry, say again." / mumble twice -> "Please tap." + button pad / say "No" / stay silent 8 s in the confirmation / deny the mic.
3. Hinglish: "operator ek ko lagao" x2. Kanglish: "operator ondu ge call madi", "houdu", "merge madi" x2 each. Record which pass: ____
4. Settings -> Simulation behaviour -> First operator never answers -> call Operator 1, Yes -> after 20 s hear "No answer, trying Operator 2."
5. DevTools device mode 390 px: layout and tap sizes. 6. Bridge must never start listening while it speaks.

## Known issues and decisions (deviations from DESIGN.md)
- State machine unchanged. `fallback.js` owns failure counting, language rotation and the spoken line (so it can say "I heard, ..."), so the controller does NOT send RECOGNITION_FAIL to the machine; that event and its test still exist but the voice layer does not use it.
- Auto-listen: after a question (CONFIRMING, LOGGING, ERROR, or a parser follow-up like "Say one or four") Bridge starts listening again after it finishes speaking. The 8 s confirm timer is re-armed when listening actually starts. While confirming, a recogniser "no-speech" is ignored and the timer decides.
- Tapping the mic while Bridge speaks cancels the speech, then listens. If Bridge starts speaking while the mic is open, the mic is closed (aborted).
- Fuzzy matching applies only to words of 4+ ASCII letters (so "do" never becomes "no"). Sound-alikes "for/to/too" are ambiguous: "call operator for" asks "Operator 4 or Operator 1?" (pairs from DESIGN's example; "to/too" -> 2 or 4 is my choice). "won", "tree" are weak but accepted.
- "cancel" means NO while a confirmation is pending, CANCEL in ERROR, ignored otherwise. "jodo"/"join"/"जोड़ो" with a slot = ADD, alone = MERGE (when two calls) else ADD.
- Parser results the parser blocks by context (yes with nothing pending, merge with one call, feeder words outside logging) are 'blocked'; the controller stays quiet or speaks a short line and does not count them as failures.
- Native-script Hindi/Kannada vocab is a starter set. Real recogniser output for hi-IN/kn-IN is unverified.
- ButtonPad shows when voice fails twice, on a mic/network banner, in ERROR (Retry/Cancel) and, while logging, feeder/status buttons. Mic stays tappable after buttons-only.
- Settings screen is partial (language, voice replies, auto merge, volume, ring timeout, simulation behaviour); Log screen lists this session's entries only. Task 3 finishes both and replaces `logs` with logStore.
- Ring tone starts on REMOTE_RINGING and repeats until a result tone or leaving RINGING.

## Next task
Task 3 (logging, polish, deploy). Upload PROJECT.md, DESIGN.md, HANDOFF.md, the task-3 file and the whole `src/` folder. First run the manual checklist above and fix what fails.

## Line count check (needs 300+ original lines in core voice flow)
- src/core (non-test): 1056   src/voice (non-test): 866   total: 1922
