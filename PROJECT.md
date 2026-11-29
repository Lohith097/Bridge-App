# PROJECT.md — Bridge (Round 2)

Bridge is a voice-first call, merge and feeder-logging assistant for BESCOM section engineers (JE/AE).
This v1 is a mobile-first Chrome web app. A browser cannot hold or merge SIM calls, so v1 has two engines
behind one interface:

1. **Simulation engine** (default): fakes ringing, answering, no-answer, hold and merge. Always works.
2. **Live engine** (Task 5, optional): real browser-to-browser voice calls over WebRTC, with a client-side
   conference mixer. This is NOT the SIM/Telecom path. The real product is a native Android default-dialer app
   (Kotlin, InCallService) and goes on the "Launch plan" slide.

Deadline: Monday 30 Nov, 11:59 PM IST.

## Tech stack (kept light)
- Vite + React (plain JavaScript, no TypeScript) + plain CSS (no Tailwind, fewer moving parts)
- Vitest for the state machine and command parser tests
- Web Speech API: SpeechRecognition (listen) and speechSynthesis (speak). Chrome only.
- Web Audio API for tones (no audio files needed)
- localStorage for contacts and logs. No backend, no database, no API keys.
- Task 5 only: `peerjs` (npm package, bundled, not a CDN) for WebRTC signalling via the free public PeerJS broker.
- Docker: node build stage, then nginx serving static files on port 3000.
- Netlify: static deploy of the same `dist` folder (free HTTPS, required for mic access).

## Folder structure
```
bridge/
├─ PROJECT.md  DESIGN.md  README.md  HANDOFF.md
├─ Dockerfile
├─ docker-compose.yml
├─ nginx.conf
├─ netlify.toml
├─ .env.example
├─ .dockerignore  .gitignore
├─ package.json  package-lock.json  vite.config.js  index.html
├─ src/
│  ├─ main.jsx
│  ├─ App.jsx                  # screen router + global providers
│  ├─ styles.css
│  ├─ core/
│  │  ├─ states.js             # state + event constants
│  │  ├─ stateMachine.js       # pure transition(state, event) -> { state, effects }
│  │  ├─ stateMachine.test.js
│  │  ├─ callEngine.js         # CallEngine interface doc + factory
│  │  ├─ simEngine.js          # simulation engine
│  │  ├─ contactsStore.js      # 8 numbered slots, localStorage
│  │  ├─ logStore.js           # feeder log, localStorage
│  │  └─ orchestrator.js       # glues machine + engine + speech + audio
│  ├─ voice/
│  │  ├─ recognizer.js         # SpeechRecognition wrapper, language rotation
│  │  ├─ speaker.js            # speechSynthesis wrapper, queue, cancel
│  │  ├─ commandParser.js      # multilingual fuzzy parser
│  │  ├─ commandParser.test.js
│  │  ├─ lexicon.js            # English / Hindi / Kannada word tables
│  │  └─ fallback.js           # noise/retry policy
│  ├─ audio/tones.js          # Web Audio ring, connect, error, merge tones
│  ├─ screens/  Home.jsx  Contacts.jsx  Log.jsx  Settings.jsx
│  ├─ components/  MicButton.jsx  StatusBar.jsx  CallList.jsx  ConfirmBar.jsx  ButtonPad.jsx
│  └─ live/                    # Task 5 only
│     ├─ roomClient.js  liveEngine.js  mixer.js  presence.js  LiveScreen.jsx
├─ tasks/   task-1 ... task-5
└─ docs/    (Task 4 output: deck-content.md, demo-script.md)
```

## Docker Compose and Netlify files (Task 1 creates these exactly)

Dockerfile
```
FROM node:20-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 3000
```

nginx.conf
```
server {
  listen 3000;
  root /usr/share/nginx/html;
  index index.html;
  add_header Permissions-Policy "microphone=(self)";
  location / { try_files $uri /index.html; }
}
```

docker-compose.yml
```
services:
  bridge:
    build: .
    ports:
      - "3000:3000"
```

netlify.toml
```
[build]
  command = "npm run build"
  publish = "dist"

[[redirects]]
  from = "/*"
  to = "/index.html"
  status = 200

[[headers]]
  for = "/*"
  [headers.values]
    Permissions-Policy = "microphone=(self)"
```

.env.example (placeholders only; the app must run without a .env)
```
# Optional. Leave unset for defaults. Used only by Task 5 live calls.
VITE_PEER_HOST=
VITE_PEER_PORT=
VITE_TURN_URL=
VITE_TURN_USER=
VITE_TURN_PASS=
```

Notes: commit `package-lock.json` (needed for `npm ci`). Chrome allows the microphone on `http://localhost`,
so Docker on port 3000 works for voice on the judge's own machine. Phones need the Netlify HTTPS link.

## Run order (one fresh chat each)
1. task-1-setup-and-state
2. task-2-voice-and-ui
3. task-3-logging-polish-deploy
4. task-5-live-calls (optional bonus; skip if time is short)
5. task-4-deck-and-demo (last, so the deck describes what really exists)

Do not skip the HANDOFF.md update at the end of each task.

## Round 2 compliance checklist
- [ ] Public GitHub repo
- [ ] `docker compose up` works on a clean machine and shows the real app at http://localhost:3000
- [ ] Compose maps `3000:3000`
- [ ] No `.env` needed; `.env.example` present with placeholders only
- [ ] No API keys anywhere in the repo (search before pushing)
- [ ] 300+ lines of original, clean code in the core voice flow (src/core + src/voice)
- [ ] Tests pass: `npm test`
- [ ] README: one-command start, simulation guide, sample commands
- [ ] Netlify link works with no login (optional bonus)
- [ ] Pitch deck PDF, max 30 pages, selectable text only, covers: problem and solution, addressable market,
      third-party dependencies with cost and availability risks, launch plan
- [ ] YouTube demo, 3 minutes or less, unlisted or public
- [ ] Submitted before 30 Nov 11:59 PM IST (aim for the evening of 30 Nov at the latest; earlier is better)
