# Task 4 — Pitch deck content (selectable-text PDF) and a 2:30 YouTube demo script

## Files to upload into the new chat
- PROJECT.md
- HANDOFF.md (must be fully updated: it tells this chat what really works)
- README.md
- this file
(The source code is not needed. Describe only what HANDOFF.md says works.)

## Exact goals and files to create
Start the chat with: "Follow tasks/task-4. Create docs/deck-content.md first, then the PDF, then docs/demo-script.md. Describe only features HANDOFF.md says work."

### A. Pitch deck, 12 to 16 slides (limit is 30 pages), real text, no text inside images
Evaluators read only the PDF text, so every point must be written as text on the slide. Charts or diagrams must have a text caption that states their meaning.
Produce `docs/deck-content.md` with slide-by-slide text, then build the PDF (use the pdf skill if available, or export from slides as PDF with text preserved) and check that the
text is selectable: run a text extraction on the PDF and confirm every slide's text appears.

Required sections and a suggested slide map:
1. Title: Bridge, one line (voice-first call, merge and feeder logging for power-distribution engineers), team name, track "Public infrastructure and civic services".
2. The problem: the fault routine today (trip, patrol, test charge, Line Clear, LC return and charging), the manual phone steps, why it is risky in traffic and rain.
3. Who has it and how often: BESCOM O&M section engineers, linemen, 66/11 kV substation operators. Use "many times a day on rainy or windy days" language and no invented numbers.
4. The solution: Bridge in one paragraph and the 7-step voice flow in text.
5. Demo summary: what the prototype does today (Simulation mode, voice commands in English, Hinglish, Kanglish, feeder log, CSV export, optional Live mode if HANDOFF says it works).
6. When things go wrong: noise, accents, misheard numbers, fallbacks (text version of the table in DESIGN.md).
7. Safety and trust: "say yes" confirmation, no switching, read-backs, human stays in charge.
8. Addressable market: PROBLEM-FIRST and honest. Use only figures you can source. In the chat, search for current numbers (BESCOM sections and sub-divisions, number of
   power distribution companies in India, field staff counts) and cite the source and year on the slide. If a number cannot be verified, write the logic instead
   ("every section office with field engineers is a user") and mark any estimate as an estimate. Never invent statistics.
9. Business model and pricing: for example per-engineer licence or a per-section pilot. Mark as a proposal.
10. Third-party dependencies, cost and availability risks (REQUIRED). A table written as text with these rows:
    - Chrome Web Speech API (recognition goes through Google's service; free; needs internet; Chrome only; no SLA; could change). Mitigation: button fallback now; on-device recognition (Android SpeechRecognizer or an open-source model) in production.
    - Netlify (free tier, static hosting; low risk).
    - Docker and GitHub (free).
    - If Live mode was built: PeerJS public broker and Google STUN (free, no uptime guarantee), TURN relay needed on some networks (paid at scale). Mitigation: self-hosted signalling and TURN.
    - Production: Android Telecom API and default-dialer role (Android only; Play Store policy for default dialer apps and permissions; carrier support for conference calls varies).
    - Languages: Kannada and Hindi recognition quality varies by accent and noise.
11. Why a web v1 and what is next: honest explanation that browsers cannot merge SIM calls.
12. Launch plan (REQUIRED): phase 0 (now) prototype and field interviews with 3 to 5 real engineers and linemen; phase 1 pilot in one BESCOM sub-division with a native Android build
    (Kotlin, InCallService, offline speech), measuring setup time and log accuracy; phase 2 more sub-divisions and other DISCOMs; phase 3 integrations (SCADA or LC register export) only if the utility asks.
    Include success metrics (setup time, post-call log accuracy within 30 seconds, missed confirmations) as targets, not results.
13. Risks and limits: Android and carrier restrictions on mic and merging during live calls, noise, adoption by a government utility, procurement time, data security.
14. Team and asks: who you are, what support you want (field access, pilot introduction, mentors).
15. Closing slide: one-line recap and links (GitHub, Netlify, YouTube).

Style: short sentences, one idea per slide, large readable text, consistent headings. Check that the finished PDF extracts as text.

### B. YouTube demo script, 2:30 target (hard limit 3:00), unlisted or public
Save as `docs/demo-script.md` with timings, what is on screen, and exact words. Suggested shape:
- 0:00 to 0:15 hook: "An engineer is riding in the rain. A feeder has tripped. Today that means pulling over and tapping through six steps. Watch this."
- 0:15 to 0:35 problem in two lines, one slide.
- 0:35 to 1:35 live voice demo (screen recording of a phone in Chrome with phone audio captured): "Auto call Operator 1", Yes, answer, no-answer fallback to Operator 2, "Auto call Lineman 1" while connected, "Merge".
  Show the spoken replies and the on-screen status.
- 1:35 to 1:55 mistake handling: say the wrong number, Bridge reads back, say "No". Then show the buttons fallback in noise.
- 1:55 to 2:15 log: hang up, "F 2", "Under LC", Yes. Show the Log screen and CSV export.
- 2:15 to 2:30 close: what is real today (simulation, optional live phone-to-phone mode), what is next (native Android default-dialer app), and the links.
Recording tips: record on a real phone with screen recording plus device audio, or on desktop Chrome; keep room noise low for the first take; do two takes and keep the better one;
have a backup recording of the flow in case recognition misbehaves; add captions (they help judges and noisy playback); upload as Unlisted, add GitHub and Netlify links in the description.
If Live mode works: add a 20-second cut showing two phones, then trim something else to stay under 3:00.

## Verification steps
1. PDF is 30 pages or fewer, and a text extraction shows all slide text (for example `pdftotext deck.pdf -` has full content).
2. Every required topic is present: problem and solution, addressable market, third-party dependencies with cost and availability risks, launch plan.
3. Every number in the deck has a source or is clearly marked as a target or estimate.
4. The deck does not claim real SIM call merging in the prototype.
5. Demo script reads in 2:30 at a normal pace (read it aloud with a timer).
6. The video is 3:00 or less and plays logged out (test in a private window).

## Handoff instructions
Update HANDOFF.md with the PDF file name, the YouTube link, and the submission checklist state. Then walk through the PROJECT.md compliance checklist one last time and submit before the deadline.
