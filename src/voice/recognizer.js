// SpeechRecognition wrapper (Chrome: webkitSpeechRecognition).
//   const rec = createRecognizer();            // or createRecognizer({ Impl }) in tests
//   rec.supported                              // false in browsers without the API
//   rec.on('start' | 'result' | 'error' | 'end', handler) -> off
//        result: { transcript, confidence, alternatives: [{ transcript, confidence }] }
//        error:  { type }   (SpeechRecognition error codes, plus 'unsupported' and 'start-failed')
//   rec.start(language) -> boolean   one utterance; restarts itself up to 3 times if Chrome ends with nothing
//   rec.stop()  (finish and deliver a result)    rec.abort()  (discard)    rec.isActive()    rec.status()

import { MAX_AUTO_RESTARTS } from './fallback.js';

export const RECOGNIZER_STATUS = Object.freeze({ UNSUPPORTED: 'unsupported', IDLE: 'idle', LISTENING: 'listening' });

const browserImpl = () => (typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null);

export function createRecognizer({ Impl = browserImpl(), maxRestarts = MAX_AUTO_RESTARTS, maxAlternatives = 3 } = {}) {
  const handlers = { start: new Set(), result: new Set(), error: new Set(), end: new Set() };
  const emit = (name, payload) => handlers[name].forEach((h) => {
    try { h(payload); } catch (err) { console.error('recognizer handler failed', err); }
  });

  let rec = null;
  let active = false;
  let want = false; // true from start() until a result, an error, a stop or the restart limit
  let restarts = 0;
  let gotResult = false;
  let gotError = false;
  let language = 'en-IN';

  function launch() {
    gotResult = false;
    gotError = false;
    const r = new Impl();
    rec = r;
    r.lang = language;
    r.interimResults = false;
    r.continuous = false;
    r.maxAlternatives = maxAlternatives;
    r.onstart = () => { if (r === rec && restarts === 0) emit('start', { language }); };
    r.onresult = (e) => {
      if (r !== rec) return;
      const last = e.results[e.results.length - 1];
      const alternatives = Array.from(last).map((a) => ({ transcript: String(a.transcript || '').trim(), confidence: a.confidence || 0 }));
      if (!alternatives.length) return;
      gotResult = true;
      emit('result', { transcript: alternatives[0].transcript, confidence: alternatives[0].confidence, alternatives });
    };
    r.onerror = (e) => {
      if (r !== rec) return;
      gotError = true;
      emit('error', { type: e.error });
    };
    r.onend = () => {
      if (r !== rec) return;
      active = false;
      if (want && !gotResult && !gotError && restarts < maxRestarts) {
        restarts += 1;
        try { launch(); active = true; return; } catch { /* fall through to a normal end */ }
      }
      want = false;
      emit('end', { restarts });
    };
    r.start();
  }

  return {
    supported: !!Impl,
    on(name, handler) {
      handlers[name].add(handler);
      return () => handlers[name].delete(handler);
    },
    start(lang) {
      if (!Impl) { emit('error', { type: 'unsupported' }); return false; }
      if (active) return false;
      if (lang) language = lang;
      want = true;
      restarts = 0;
      try {
        launch();
        active = true;
        return true;
      } catch (err) {
        want = false;
        active = false;
        emit('error', { type: 'start-failed', message: err && err.message });
        return false;
      }
    },
    stop() { want = false; if (rec && active) rec.stop(); },
    abort() { want = false; if (rec && active) rec.abort(); },
    isActive: () => active,
    getLanguage: () => language,
    status: () => (!Impl ? RECOGNIZER_STATUS.UNSUPPORTED : active ? RECOGNIZER_STATUS.LISTENING : RECOGNIZER_STATUS.IDLE),
  };
}
