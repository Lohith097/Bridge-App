# DESIGN.md — Bridge UI, state machine, parser, audio, fallbacks

## 1. Principles
- Voice is the main way to operate Bridge. Every voice action has a big-button equivalent.
- Nothing is dialled without a spoken or tapped Yes.
- Bridge does no switching. Human confirmation stays with the engineer.
- Readable in rain and sunlight: high contrast, large type, no thin fonts.
- Every step is spoken back and shown on screen, so the engineer can glance or just listen.

## 2. Layout (mobile first, 360 to 430 px wide, portrait)
Colours: background #0B1220 (near black), text #FFFFFF, accent yellow #FFC400, success #00C853,
danger #FF3B30, hold orange #FF9100. Minimum body text 18 px, status text 24 px, buttons at least 64 px tall.
Respect `prefers-reduced-motion`. Keep the screen awake while a call is active (Screen Wake Lock, if supported).

Bottom tab bar (4 tabs, 72 px): Home, Contacts, Log, Settings.

### Home
1. Top: StatusBar. One line of state text, 24 px bold (for example "Ringing Operator 1"), plus a mode badge: SIMULATION or LIVE.
2. Heard strip: last heard words, with a confidence dot (green/amber/red).
3. Middle: CallList. One row per person: slot label, state chip (Ringing, Connected, On hold, Merged), timer.
4. Centre: MicButton, a circle at least 55% of the screen width. States: idle (yellow), listening (pulsing red ring),
   speaking (blue), disabled (grey). Tap to start listening. Long press is not used.
5. ConfirmBar (appears only when a confirmation is pending): giant YES (green) and NO (red) side by side, each at least 96 px tall.
6. ButtonPad (appears after fallback triggers): grid of slot buttons (Operator 1-4, Lineman 1-4), Merge, Hold, Hang up, Retry.
7. Footer link: "Tap to type a command" is NOT provided. There is no keyboard on Home.

### Contacts
List of 8 fixed slots: Operator 1 to 4, Lineman 1 to 4. Each row: slot id, label (for example "Dommasandra MUSS"), phone number
(or Live ID in live mode), backup pointer. Tap a row to edit in a bottom sheet (label, number, backup). Seed demo data on first run:
Operator 1 Dommasandra (backup Operator 2), Operator 2 Sarjapur (backup none), Operator 3 Hebbal, Operator 4 Whitefield,
Lineman 1 to 4 with placeholder labels such as "Ravi, Sarjapur". Use fake numbers only (for example 0000000001).

### Log
Top: "Latest status by feeder" cards (substation, feeder, status chip, time). Below: full history, newest first.
Status chips: Tripped (red), Under LC (orange), Charged (green). Buttons: Export CSV, Clear log (with confirm).
Add Entry manually (tap) exists for corrections only.

### Settings
Auto merge (toggle), Ring timeout (10, 20, 30 s; default 20), Hold delay is not needed, Silence cancel (8 s fixed),
Speech language (Auto, English India, Hindi, Kannada), Voice replies on/off, Volume, Simulation mode (toggle, default ON),
Simulation behaviour (Always answer, Random no-answer, First operator never answers), Reset demo data, About.

## 3. State machine (pure function, fully unit-tested)
States: IDLE, CONFIRMING, RINGING, CONNECTED, ON_HOLD, MERGED, LOGGING, ERROR.

Context carried alongside state: pendingAction, calls[] (id, slot, state), activeCallId, attempt (primary or backup),
failCount, logDraft {substation, feeder, status}, autoMerge.

Events: VOICE_COMMAND(intent), YES, NO, TIMEOUT_CONFIRM, DIAL_STARTED, REMOTE_RINGING, REMOTE_ANSWERED,
REMOTE_NO_ANSWER, REMOTE_BUSY, REMOTE_ENDED, HOLD, RESUME, MERGE, ADD, DROP, HANGUP, LOG_FEEDER, LOG_STATUS, LOG_CONFIRM,
LOG_SKIP, RECOGNITION_FAIL, ERROR, RESET.

| From | Event | To | Effects (spoken + shown) |
|---|---|---|---|
| IDLE | VOICE_COMMAND(call slot) | CONFIRMING | Say "Calling Operator 1, Dommasandra. Say yes to call." Show YES/NO. Start 8 s confirm timer. |
| CONFIRMING | YES | RINGING | Dial. Status "Ringing Operator 1". Start ring timer. |
| CONFIRMING | NO or TIMEOUT_CONFIRM | IDLE (or previous CONNECTED) | Say "Cancelled." Nothing dialled. |
| RINGING | REMOTE_ANSWERED | CONNECTED | Connect tone. Say "Operator 1 connected." |
| RINGING | REMOTE_NO_ANSWER and backup exists | RINGING | Hang up. Say "No answer, trying Operator 2." Dial backup without a new Yes only if the original Yes named the backup chain. |
| RINGING | REMOTE_NO_ANSWER and no backup left | ERROR | Say "No answer from both operators. Say retry or cancel." |
| RINGING | REMOTE_BUSY | same rule as no answer | Say "Operator 1 is busy." then backup rule. |
| CONNECTED | VOICE_COMMAND(call slot) | CONFIRMING | Say "Holding Lineman 1." Put current call on hold only after Yes. Then continue normal flow. |
| CONNECTED | HOLD | ON_HOLD | Say "Lineman 1 on hold." |
| ON_HOLD | REMOTE_ANSWERED (second call) | CONNECTED (two calls: one held, one active) | If autoMerge, immediately MERGE. Else say "Operator 1 connected. Say merge." |
| ON_HOLD / CONNECTED (2 calls) | MERGE | MERGED | Merge tone. Say "Merged. Lineman 1 and Operator 1 are on the line." |
| MERGED | ADD(slot) | CONFIRMING then RINGING then MERGED | Same confirm rule as any call. |
| MERGED | DROP(slot) | MERGED (or CONNECTED if one left) | Say "Dropped Lineman 2." |
| any with calls | HANGUP / REMOTE_ENDED (last call) | LOGGING | Say "Call ended. Which feeder?" |
| LOGGING | LOG_FEEDER | LOGGING (step: status) | Say "Feeder F 2. Tripped, Under LC, or Charged?" |
| LOGGING | LOG_STATUS | LOGGING (step: confirm) | Say "Logging Dommasandra, F 2, Under LC. Say yes to save." |
| LOGGING | LOG_CONFIRM(yes) | IDLE | Save entry. Say "Saved." |
| LOGGING | LOG_CONFIRM(no) | LOGGING (step: feeder) | Say "Okay. Which feeder?" |
| LOGGING | LOG_SKIP | IDLE | Say "Skipped." (skip is allowed but flagged in log as "not logged") |
| any | RECOGNITION_FAIL twice | same state, buttons-only flag on | Say "Please tap." Show ButtonPad. |
| any | ERROR | ERROR | Error tone. Say what failed. Offer Retry and Cancel. |
| ERROR | RESET or Cancel | IDLE | Clear context. |

Rules:
1. A call is only started from CONFIRMING after YES. This is enforced in the machine, not the UI, and has a test.
2. Silence for 8 s in CONFIRMING is treated as NO.
3. Ring timeout comes from Settings (default 20 s).
4. ABORT is not a feature. NO and Cancel cover mistakes, and "hang up" ends calls.
5. Every transition returns `effects` (speak, tone, dial, hangup, hold, merge, saveLog, setTimer). The orchestrator runs the effects. The machine itself has no side effects, so tests are trivial.

## 4. Multilingual command parser
Input: transcript string, context (state, which slots exist, pending confirmation). Output:
`{ intent, slot, feeder, status, confidence, alternatives[] }`.

Pipeline:
1. Normalise: lowercase, trim, strip punctuation, collapse spaces, convert digits and number words to digits.
2. Transliterate known Devanagari and Kannada script tokens through lexicon.js (Chrome returns native script when the recognition language is hi-IN or kn-IN).
3. Intent detection by keyword sets plus fuzzy match (Levenshtein distance 1 for words up to 5 letters, 2 for longer). Ignore filler words such as "please", "ji", "sir".
4. Slot detection: role word (operator or lineman, plus variants) and number. Both required. A role with no number gives an `ask` result.
5. Score = 0.5 * recogniser confidence + 0.3 * intent match quality + 0.2 * slot match quality.
6. If score < 0.6: ask again. If two intents or slots score within 0.1: ask a disambiguation question ("Did you mean Operator 1 or Operator 4? Say one or four.").
7. Context rules: YES/NO words are only accepted when a confirmation is pending; MERGE only when two calls exist; feeder and status only in LOGGING.

Lexicon (starter; extend in lexicon.js and tests):

Intents
- CALL: call, auto call, dial, phone, lagao, lagao ji, call karo, call madi, call maadi, kare maadi, ಕರೆ ಮಾಡಿ, कॉल करो, लगाओ
- MERGE: merge, marge, merge karo, merge madi, merge maadi, join, conference, ವಿಲೀನ, जोड़ो, मर्ज
- HOLD: hold, wait, hold karo, hold madi, ruko, nillisu
- RESUME: resume, unhold, wapas, continue
- ADD: add, jodo, serisi, add karo
- DROP: drop, remove, hata do, hatao, tegedu
- HANGUP: hang up, end call, cut, disconnect, kaat do, katt, mugisu
- RETRY: retry, again, dobara, mattomme, phir se
- CANCEL: cancel, stop, leave it, rehne do
- YES: yes, yeah, haan, haa, han, ha, ji haan, houdu, hauda, sari, ok, okay, theek hai, ಹೌದು, हाँ
- NO: no, nahi, nahin, beda, illa, cancel, mat karo, ಬೇಡ, नहीं
- SKIP: skip, later, baad mein

Roles: operator (operater, opretor, ऑपरेटर, ಆಪರೇಟರ್), lineman (line man, linemen, line, लाइनमैन, ಲೈನ್‌ಮ್ಯಾನ್)

Numbers
- 1: one, ek, ondu, onde, won, 1
- 2: two, do, eradu, to, too, 2
- 3: three, teen, mooru, moru, tree, 3
- 4: four, chaar, char, naalku, nalku, for, 4

Feeder: letters F or "feeder" followed by number (F 2, feeder two, eff two, F do). Accept 1 to 20.
Status: tripped (tripped, tripp, stripped, trip, ट्रिप), under LC (under LC, under L C, LC, line clear, under el see), charged (charged, charge, test charged, charging, on). Map close sounds to the closest status and ALWAYS read back.

Example sentences the tests must cover (at least 30): "Auto call Operator 1", "operator ek ko lagao", "operator ondu ge call madi",
"call lineman two", "merge", "marge karo", "merge madi", "add lineman 2", "drop lineman 2", "haan", "houdu", "beda", "cancel",
"hang up", "F 2", "feeder two", "stripped", "under LC", "charged", "retry", noisy cases such as "call operator... uh... 3", and
ambiguous ones such as "call operator for" (4 vs for).

## 5. Audio cues (Web Audio, generated in code)
- Listening start: short rising blip (880 Hz, 80 ms)
- Heard and understood: single soft tick (660 Hz, 50 ms)
- Not understood: two low beeps (220 Hz x2)
- Ringing: repeating 440 Hz + 480 Hz double pulse, 1 s on, 2 s off (like an Indian ringback)
- Connected: two rising notes (523 Hz then 784 Hz)
- Merged: three rising notes
- Error: long low buzz (150 Hz, 400 ms)
- Saved: bright two-note chime
Spoken replies use speechSynthesis, language en-IN by default. Cancel any ongoing speech before speaking a new line.
Duck tones while speaking. Respect the Settings volume. Voice replies can be turned off (tones remain).

## 6. Fallback and noise policy
| Situation | Detection | Response |
|---|---|---|
| Nothing heard | recogniser `no-speech`, or empty result | Say "Sorry, say again." Show buttons for the current step. failCount + 1 |
| Low confidence | score < 0.6 | Say "I heard, [words]. Say again." Show buttons |
| Two failures in a row | failCount >= 2 | Buttons-only mode for this step. Say "Please tap." Re-enable voice after one successful tap |
| Wrong language guess | failCount 1 or 2 with Auto language | Rotate recognition language en-IN, hi-IN, kn-IN |
| Misheard number | any call command | Always read back the slot and label before dialling. Wrong slot is caught at Yes |
| Ambiguous command | two scores within 0.1 | Ask a disambiguation question ("Say one or four") |
| Misheard feeder or status | LOGGING step | Always read back, save only after Yes |
| Mic permission denied | NotAllowedError | Show a banner "Allow the microphone", buttons-only mode |
| Speech not supported | no SpeechRecognition API | Banner "Use Chrome on Android or desktop", buttons-only mode |
| Mic blocked during a real call | recogniser ends repeatedly | Keep spoken updates and buttons, tell the user once |
| Offline or recognition network error | `network` error | Banner "Voice needs internet in Chrome", buttons-only mode |
| Recognition stops by itself | `end` event while listening | Auto-restart up to 3 times, then show the mic button as idle |
Chrome's speech recognition uses Google's servers, so voice needs internet. Say this in the deck as a dependency.

## 7. Accessibility
Large targets, visible focus, `aria-live="polite"` on the status line, colour is never the only signal (use text chips), and the
screen works with the mic button alone plus the confirm buttons.
