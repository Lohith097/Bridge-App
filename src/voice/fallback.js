// The fallback and noise policy (DESIGN.md section 6) as pure functions. No browser APIs here.
// The voice controller keeps one `fb` object and replaces it with the result of each call.

export const LANGS = Object.freeze(['en-IN', 'hi-IN', 'kn-IN']);
export const MAX_AUTO_RESTARTS = 3;

export const BANNERS = Object.freeze({
  denied: 'Allow the microphone',
  unsupported: 'Use Chrome on Android or desktop',
  offline: 'Voice needs internet in Chrome',
  noMic: 'No microphone found',
});

export const initialFallback = () => ({ failCount: 0, buttonsOnly: false, langIndex: 0 });

// Which recognition language to use. A fixed setting wins; "auto" follows the rotation.
export function languageFor(fb, setting = 'auto') {
  return setting !== 'auto' && LANGS.includes(setting) ? setting : LANGS[fb.langIndex % LANGS.length];
}

// failure: { type: 'no-speech' | 'low-confidence', heard? }
// Returns { fb, line, buttons, rotated }: what to say, whether to show the button pad, and whether the language changed.
export function recordFailure(fb, failure, setting = 'auto') {
  const failCount = fb.failCount + 1;
  const buttons = failCount >= 2;
  const rotated = setting === 'auto' && failCount <= 2;
  let line;
  if (buttons) line = 'Please tap.';
  else if (failure.type === 'low-confidence' && failure.heard) line = `I heard, ${failure.heard}. Say again.`;
  else line = 'Sorry, say again.';
  return {
    fb: { failCount, buttonsOnly: buttons, langIndex: rotated ? (fb.langIndex + 1) % LANGS.length : fb.langIndex },
    line,
    buttons,
    rotated,
  };
}

// One successful command or button tap turns voice back on. The language that worked is kept.
export const recordSuccess = (fb) => ({ ...fb, failCount: 0, buttonsOnly: false });

// Map a SpeechRecognition error code to a policy decision.
// -> { ignore } | { noSpeech } | { banner, buttonsOnly, tone }
export function classifyError(type) {
  switch (type) {
    case 'no-speech': return { noSpeech: true };
    case 'aborted': return { ignore: true };
    case 'not-allowed':
    case 'service-not-allowed': return { banner: BANNERS.denied, buttonsOnly: true, tone: 'notUnderstood' };
    case 'network': return { banner: BANNERS.offline, buttonsOnly: true, tone: 'notUnderstood' };
    case 'audio-capture': return { banner: BANNERS.noMic, buttonsOnly: true, tone: 'notUnderstood' };
    case 'unsupported': return { banner: BANNERS.unsupported, buttonsOnly: true, tone: null };
    case 'language-not-supported': return { rotate: true };
    default: return { ignore: true };
  }
}

export const shouldRestart = (restarts) => restarts < MAX_AUTO_RESTARTS;
