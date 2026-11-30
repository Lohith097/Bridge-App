// SpeechRecognition wrapper (Chrome: webkitSpeechRecognition).
//   const rec = createRecognizer();            // or createRecognizer({ Impl, setTimer, clearTimer }) in tests
//   rec.supported                              // false in browsers without the API
//   rec.on('start' | 'interim' | 'result' | 'error' | 'end', handler) -> off
//        interim: { transcript }   partial words while the user is still talking. Never act on these.
//        result:  { transcript, confidence, alternatives: [{ transcript, confidence }] }   FINAL results only (isFinal)
//        error:   { type }   (SpeechRecognition error codes, plus 'unsupported', 'start-failed' and 'stalled')
//   rec.start(language) -> boolean   one utterance; restarts itself up to 3 times if Chrome ends with nothing
//   rec.stop()   finish and deliver what was heard      rec.abort()   discard, force-close, emits 'end' immediately
//   rec.isActive()    rec.status()
//
// Session hygiene: every launch creates a fresh instance and first detaches + aborts the previous one, and a watchdog
// force-closes a session that never ends (Chrome sometimes drops onend), so voice does not degrade over a long session.

import { MAX_AUTO_RESTARTS } from './fallback.js';

export const RECOGNIZER_STATUS = Object.freeze({ UNSUPPORTED: 'unsupported', IDLE: 'idle', LISTENING: 'listening' });

const browserImpl = () => (typeof window === 'undefined' ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null);

function destroy(r) {
  if (!r) return;
  r.onstart = null; r.onresult = null; r.onerror = null; r.onend = null;
  try { r.abort(); } catch { /* already stopped */ }
}

export function createRecognizer({
  Impl = browserImpl(),
  maxRestarts = MAX_AUTO_RESTARTS,
  maxAlternatives = 5, // Android often puts the right digit in alternative #2 or #3
  watchdogMs = 20000,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (h) => clearTimeout(h),
} = {}) {
  const handlers = { start: new Set(), interim: new Set(), result: new Set(), error: new Set(), end: new Set() };
  const emit = (name, payload) => handlers[name].forEach((h) => {
    try { h(payload); } catch (err) { console.error('recognizer handler failed', err); }
  });

  let rec = null;
  let active = false;
  let want = false; // true from start() until a result, an error, a stop/abort or the restart limit
  let restarts = 0;
  let gotResult = false;
  let gotError = false;
  let language = 'en-IN';
  let watchdog = null;

  const stopWatchdog = () => { if (watchdog !== null) { clearTimer(watchdog); watchdog = null; } };

  function launch() {
    gotResult = false;
    gotError = false;
    destroy(rec); // never leave an old instance alive
    stopWatchdog();
    const r = new Impl();
    rec = r;
    r.lang = language;
    r.interimResults = true; // so we can see the user is still talking; only isFinal results are delivered
    r.continuous = false;
    r.maxAlternatives = maxAlternatives;
    r.onstart = () => { if (r === rec && restarts === 0) emit('start', { language }); };
    r.onresult = (e) => {
      if (r !== rec) return;
      let interim = '';
      for (let i = e.resultIndex || 0; i < e.results.length; i += 1) {
        const res = e.results[i];
        const alternatives = Array.from(res).map((a) => ({ transcript: String(a.transcript || '').trim(), confidence: a.confidence || 0 }));
        if (!alternatives.length) continue;
        if (res.isFinal) {
          gotResult = true;
          emit('result', { transcript: alternatives[0].transcript, confidence: alternatives[0].confidence, alternatives });
        } else {
          interim += ` ${alternatives[0].transcript}`;
        }
      }
      if (interim.trim()) emit('interim', { transcript: interim.trim() });
    };
    r.onerror = (e) => {
      if (r !== rec) return;
      gotError = true;
      emit('error', { type: e.error });
    };
    r.onend = () => {
      if (r !== rec) return;
      stopWatchdog();
      active = false;
      if (want && !gotResult && !gotError && restarts < maxRestarts) {
        restarts += 1;
        try { launch(); active = true; return; } catch { /* fall through to a normal end */ }
      }
      want = false;
      emit('end', { restarts });
    };
    r.start();
    watchdog = setTimer(() => {
      if (r !== rec || !active) return;
      destroy(r);
      rec = null;
      active = false;
      want = false;
      emit('error', { type: 'stalled' });
      emit('end', { restarts, stalled: true });
    }, watchdogMs);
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
        stopWatchdog();
        emit('error', { type: 'start-failed', message: err && err.message });
        return false;
      }
    },
    stop() { want = false; if (rec && active) { try { rec.stop(); } catch { /* ignore */ } } },
    // Force-close right now, even if Chrome never fires onend. Safe to call at any time.
    abort() {
      want = false;
      stopWatchdog();
      const wasActive = active;
      destroy(rec);
      rec = null;
      active = false;
      if (wasActive) emit('end', { restarts, aborted: true });
    },
    isActive: () => active,
    getLanguage: () => language,
    status: () => (!Impl ? RECOGNIZER_STATUS.UNSUPPORTED : active ? RECOGNIZER_STATUS.LISTENING : RECOGNIZER_STATUS.IDLE),
  };
}
