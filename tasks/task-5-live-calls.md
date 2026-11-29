# Task 5 (optional bonus) — Live mode: two or three phones on the Netlify link make real voice calls and merge

## What this adds, and the honest limits
Goal: open the Netlify link on 2 or 3 phones, join the same room with a role, set a status, and place a real voice call from the engineer's phone to a
lineman's or operator's phone. With 3 phones, the engineer can merge both into one conference.

How it works:
- WebRTC carries the voice (browser to browser, peer to peer).
- Signalling uses the free public PeerJS broker through the `peerjs` npm package. No API key. A peer's ID is derived from the room and slot, for example
  `bridge-K7P2-operator1`, `bridge-K7P2-lineman1`, `bridge-K7P2-eng`.
- A small data channel carries status ("Available", "Busy", "Off duty"), hold and hang-up notices.
- Merge is done inside the engineer's browser: a Web Audio mixer gives each remote person the engineer's mic plus every OTHER remote person
  (mix-minus, so nobody hears their own echo). No server mixes the audio.
- The existing voice flow and state machine stay as they are. Live mode is a second implementation of the same CallEngine interface (DESIGN.md / Task 1).

Limits to state honestly in the deck and README:
- This is not a SIM or phone-network call. It needs internet on all phones.
- Peer-to-peer can fail on some mobile networks (carrier NAT) without a TURN relay. Free STUN is configured. Same Wi-Fi is the most reliable for the demo.
  An optional TURN server can be set with the VITE_TURN_* variables (placeholders in `.env.example`); the app must work without them.
- The public PeerJS broker has no uptime guarantee. Make the broker host configurable (VITE_PEER_HOST, VITE_PEER_PORT).
- Using Chrome speech recognition and an active WebRTC microphone at the same time can be unreliable on some Android phones. Test it first (step 1 below).
  If it fails, fall back to: voice commands only when the engineer taps the mic (listening paused during the call), plus the button pad.
- Merge needs 3 phones (or 2 phones plus a laptop tab) to demonstrate. A one-to-one call needs just 2.
- Anyone who knows the room code can join. Rooms are for demos only, so say that. Do not call this secure.

## Files to upload into the new chat
- PROJECT.md, DESIGN.md, HANDOFF.md, README.md, this file
- the whole `src/` folder, `package.json`, `.env.example`, `netlify.toml`, `nginx.conf`

## Exact goals and files to create or edit
Start the chat with: "Follow tasks/task-5. Keep Simulation mode as the default. Live mode must never break the Docker or Netlify build when the network is down."

1. Install `peerjs` as a normal dependency (bundled, not a CDN). Keep `docker compose up` working with zero keys.
2. `src/live/roomClient.js`: create a PeerJS `Peer` with ID `bridge-{ROOM}-{slotId}`; handle ID-taken errors ("That role is already in use in this room");
   expose `connectToSlot(slotId)` for data channels; reconnect on broker disconnect; config from optional VITE_ vars with defaults.
3. `src/live/presence.js`: each phone broadcasts its status over a data channel to the engineer. The engineer opens data channels to all 8 slots plus every
   few seconds re-checks; unreachable slots show "Offline". Statuses: Available, Busy, On another call, Off duty. Contacts screen shows the live status chip.
4. `src/live/mixer.js`: AudioContext conference mixer. For each remote stream create a MediaStreamAudioSourceNode. For each remote peer X, build a MediaStreamDestination
   fed by the engineer mic plus all other remotes except X, and send that track via `RTCRtpSender.replaceTrack`. Provide `add(peerId, stream)`, `remove(peerId)`,
   `setHeld(peerId, bool)`, `enableMerge(bool)`. Set echoCancellation, noiseSuppression and autoGainControl true on getUserMedia.
5. `src/live/liveEngine.js`: implements the CallEngine interface:
   - `dial(slotId)`: call the peer with the engineer mic; emit `ringing`; the callee sees a full-screen incoming-call card with big Answer and Decline buttons and a ring tone.
   - Answer emits `answered`; Decline emits `busy`; no response for the ring timeout emits `noAnswer` (so the state machine's backup logic works unchanged).
   - `hold(callId)`: mute both directions for that peer and send a `hold` message so the other phone shows "You are on hold".
   - `merge()`: turn on the mixer so all held and active remotes join one mix-minus conference. The machine moves to MERGED as designed.
   - `hangup(callId)`, `participants()`, and `ended` events when the remote closes.
6. `src/live/LiveScreen.jsx`: join screen: room code (generate 4 characters or enter one), role (Engineer, Operator 1 to 4, Lineman 1 to 4), status selector, a mic check, and a
   "Share room" button (copies the Netlify link with `?room=K7P2`). Callees (non-engineer roles) get a simple screen: status selector, incoming call card, in-call screen with
   Hang up, and a "Call engineer" button. Only the Engineer role gets the full voice-controlled Home.
7. Settings: add a Mode switch (Simulation or Live). Live shows the room, role and connection state. Default stays Simulation.
8. Orchestrator: use `createEngine('live', {...})` when Live is on. No state machine changes needed except mapping engine events (verify with the existing tests plus a new
   fake-live-engine test).
9. README: add a "Live mode" section with the steps below and the limits above.

## Verification steps
1. FIRST test (30 minutes max): on a real Android phone in Chrome, join as Engineer, start a one-to-one call to a second device, then tap the mic and say
   "Hold". Record whether recognition keeps working during the call. If not, apply the tap-to-listen fallback and say so in HANDOFF.md.
2. Two phones, same Wi-Fi: Phone A joins as Engineer, Phone B joins as Operator 1 with status Available. A says "Auto call Operator 1", "Yes". B shows the incoming call card.
   B taps Answer. Both can hear each other. Hang up works from both sides.
3. B sets status "Busy". A's Contacts shows it. Calling still asks Yes, and Bridge says the person is Busy (do not block the call).
4. No-answer: B ignores the call. After 20 seconds Bridge says "No answer, trying Operator 2" (set up a third phone or a laptop tab as Operator 2 and confirm it rings).
5. Three devices: A calls Lineman 1, then Operator 1, says "Merge". All three hear each other and no one hears their own echo (use headphones for the demo).
6. Test on mobile data for one phone and note whether it connects. If it fails, record that TURN would be needed.
7. Disconnect the internet on A: the app does not crash, shows a clear banner, and Simulation mode still works.
8. `docker compose up --build` and the Netlify build still pass with no keys. `npm test` passes.

## Handoff instructions
Update HANDOFF.md: mark Task 5 done or partly done, say exactly what worked (one-to-one, merge, mobile data, mic during call), what failed, the room and role join steps,
the final Live mode file list, and whether Live is safe to show in the demo video. Keep Simulation as the default in the README. Next: Task 4, upload PROJECT.md, HANDOFF.md,
README.md and the task-4 file only (the `src/` folder is not needed).
