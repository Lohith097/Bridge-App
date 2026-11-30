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
| 2 Voice and UI | built; first Chrome test found 8 bugs, all patched (see "Task 2 bug-fix round"); re-test in Chrome pending | 29 Nov | |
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
- `createRecognizer({Impl?, maxRestarts?, maxAlternatives? (default 5), watchdogMs?, setTimer?, clearTimer?})`: `supported, on('start'|'interim'|'result'|'error'|'end', fn) -> off, start(lang) -> bool, stop(), abort() (force-close, emits 'end' at once), isActive(), getLanguage(), status()`.
  result = FINAL only `{ transcript, confidence, alternatives:[{transcript, confidence}] }`, interim = `{ transcript }` (display only), error = `{ type }` (also 'stalled').
- `createSpeaker({getVolume, synth?, Utterance?, rate?, timers?})`: `supported, speak(text), cancel(), isSpeaking(), recentLines(), onSpeakingChange(fn(bool)) -> off, setEnabled(bool), setVolume(0..1)`; `chooseVoice(voices)`.
  Lines spoken in the same tick are queued; a line from a later tick cancels the current one.
- fallback.js (pure): `initialFallback()`, `recordFailure(fb, {type, heard?}) -> {fb, line, buttons}`, `recordSuccess(fb)`, `classifyError(type)`, `languageFor(fb, setting)` (always the Settings language, default en-IN), `shouldRestart(n)`, `LANGS`, `BANNERS`.
- `createTones({getVolume, AudioContextCtor?})`: `unlock(), play(name), stopRing(), isRinging(), duck(bool)`. Names: listenStart, heard, notUnderstood, ring, connected, merged, error, saved.
- `createVoiceController({orchestrator, recognizer, speaker, tones, getSettings, timers})`: `tapMic(), press(event), setHandsFree(bool), getSnapshot() -> {mic, heard, banner, buttonsOnly, handsFree, language, supported}, subscribe, destroy`. Orchestrator snapshot now also has `confirmEpisode`.
- `createSettingsStore()`: `get, set(patch), reset, subscribe`. Keys: autoMerge, ringTimeoutSec, language (en-IN|hi-IN|kn-IN), handsFree, voiceReplies, volume, simulationMode, simBehaviour.
- `runtime.js` exports the live singletons: settings, orchestrator, recognizer, voice, contacts, logs (in-memory stub until Task 3's logStore), engineMode.

## What is tested
- Automated: 194 tests in 8 files, **all passing under a temporary Vitest shim** (sandbox has no network). Real `npm test` still needs to be run by you.
  stateMachine 42, engines/contacts/orchestrator 13, commandParser 59, fallback 11, recognizer 10, speaker 9, tones 4, voiceController 46.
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
- Auto-listen: after a question (CONFIRMING, LOGGING, ERROR, a parser follow-up, or the "Say merge" prompt with two calls) Bridge listens again ~250 ms after it finishes speaking. The 8 s confirm timer is armed once, when the mic first opens for that confirmation. While confirming, no-speech/end are ignored and the mic is restarted until the timer decides.
- Tapping the mic while Bridge speaks cancels the speech, then listens. If Bridge starts speaking while the mic is open, the mic is closed (aborted).
- Fuzzy matching applies only to words of 4+ ASCII letters (so "do" never becomes "no"). Sound-alikes "for/to/too" are ambiguous: "call operator for" asks "Operator 4 or Operator 1?". "won", "tree" are weak but accepted.
- "cancel" means NO while a confirmation is pending, CANCEL in ERROR, ignored otherwise. "jodo"/"join"/"जोड़ो" with a slot = ADD, alone = MERGE (when two calls) else ADD.
- Parser results the parser blocks by context (yes with nothing pending, merge with one call, feeder words outside logging) are 'blocked'; the controller stays quiet or speaks a short line and does not count them as failures.
- Native-script Hindi/Kannada vocab is a starter set. Real recogniser output for hi-IN/kn-IN is unverified.
- ButtonPad shows when voice fails twice, on a mic/network banner, and in ERROR (Retry/Cancel). While logging, the status + feeder + Skip log pad is always shown. Hang up is a separate persistent button. The mic stays tappable after buttons-only.
- Settings screen is partial (language, voice replies, auto merge, volume, ring timeout, simulation behaviour); Log screen lists this session's entries only. Task 3 finishes both and replaces `logs` with logStore.
- Ring tone starts on REMOTE_RINGING and repeats until a result tone or leaving RINGING.

## Task 2 bug-fix round (from the first Chrome test)
1. Confirmation no longer cancels in 1-2 s. Likely root cause: the mic heard Bridge's own "If no answer I will try Operator 2" and parsed "no" as NO. Fixes: ~250 ms delay after speech before the mic opens; yes/no must be a short clean phrase (no unknown words, max 3 items), so "no answer" is not NO; transcripts that sit inside Bridge's recent speech are ignored; during CONFIRMING a no-speech/end restarts the mic until the 8 s timer (armed once per confirmation via `confirmEpisode`) expires. Added yep/yup.
2. Only `isFinal` results are acted on (interim shown as "Hearing: ..." only). "call operator"/"call lineman" with no number is held ~800 ms (extended while the user keeps talking, max 3 s) and joined with the next words; otherwise Bridge asks "Which operator? Say 1 to 4." and the answer can be a bare number ("1", "one", "ek") or a full phrase ("lineman 1").
3. Language rotation removed. Default en-IN, fixed by the Settings selector (old "auto" migrates to en-IN). Speech safety timeout = estimate (75 ms/char) + 2 s, then cancel and move on. Every recognizer launch aborts and detaches the previous instance; a 20 s watchdog force-closes a session that never fires onend; `abort()` closes immediately.
4. Hang-up words: disconnect, end, end call, cut, cut call, hang up, drop (bare "drop" = hang up; "drop lineman 2" still drops one person). Merge/hang up verified by tests with two calls; with two calls on the line Bridge now also opens the mic after "Say merge".
5. Mic tap always resets failCount, leaves tap-only mode, aborts any stale session and listens immediately (cancels speech first, no delay).
6. Persistent red Hang up (sticky, top of Home) whenever any call exists. While LOGGING: Skip log + status + feeder buttons always visible (status can be tapped before the feeder). Mic shrinks during calls/logging so the pad is reachable.
7. Hands-free toggle (Home and Settings): reopens the mic on end (quietly, 400 ms), pauses while Bridge speaks, acts only on commands scoring >= 0.85 and at most 6 words; background talk, low-confidence phrases, stray yes/no are ignored silently and are not counted as failures. First use: toggling starts the mic; after a page reload tap the mic once (browser rule).
8. Badge no longer clips: status bar wraps, badge is `nowrap` at 13 px, `.main` hides horizontal overflow.
- Still unverified in a real browser: whether the grace buffer reopens the mic fast enough to catch a slow "one" (Chrome restarts take ~200-500 ms), and hands-free battery/noise behaviour. Report phrases that still fail.

## Android number-recognition round
Problem: Android Chrome heard "call operator" but not 1-4, even when Bridge asked "Which operator? Say 1 to 4".
Likely causes found: (a) "2"/"4" arrive as "to"/"for", and the old parser answered those with a "Did you mean ... ?" question that looped; (b) words like "want", "free", "first", "tu" were unknown; (c) only 3 alternatives, best-first ranking by confidence.
1. `maxAlternatives` = 5. `parseAlternatives` now loops all alternatives in the order Chrome returned them and takes the FIRST that parses to a valid command/slot (before: highest-ranked/highest-confidence).
2. Digit words 1-4 mapped directly, NO ambiguity prompt (the old for/to/too confusion table and its question are deleted). 1: 1 one won want wan first ek ondu; 2: 2 two to too tu second do eradu; 3: 3 three tree free third teen mooru; 4: 4 four for fore fourth char nalku. "number 1" works (the word "number" is dropped); "1st/2nd/3rd/4th", "1.", "One.", "#2" work (punctuation stripped, "st/nd/rd/th" ignored). Sound-alikes score 0.9 instead of 1.0. So "call operator for" is now Operator 4 and "call lineman to" is Lineman 2 straight away.
3. While a slot question is open (`slotPrompt` set, 15 s): any valid answer is accepted even in hands-free (the 0.85 / 6-word gate is bypassed for valid commands; casual chatter that is not a command is still ignored), and an interim result unchanged for 300 ms is accepted without waiting for isFinal. Outside a slot prompt interim results are still never acted on.
4. On-screen `1 2 3 4` buttons (96 px) appear whenever Bridge asks "Which operator/lineman?" (Operator/Lineman buttons if only the number was heard, all 8 slots if neither), plus Cancel. The Heard strip shows the exact raw text Chrome returned and an "All heard:" line with every alternative (monospace) so you can see what Android actually sends.
- Trade-off to know: because "to", "too", "for", "won", "want", "free" now count as numbers, a stray "to"/"for" near a role word can be read as 2/4 (e.g. "call to operator"). Confirmation (YES/NO) still protects every call.
- Please check on the phone: say 1, 2, 3, 4 at the prompt and send me the "Heard" and "All heard" lines for any that still fail.

## Next task
Task 3 (logging, polish, deploy). Upload PROJECT.md, DESIGN.md, HANDOFF.md, the task-3 file and the whole `src/` folder. First run the manual checklist above and fix what fails.

## Line count check (needs 300+ original lines in core voice flow)
- src/core (non-test): ~1060   src/voice (non-test): ~1000   total: ~2060 (re-run `find src -type f | xargs wc -l`)
