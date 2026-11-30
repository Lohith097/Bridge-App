// The fallback and noise policy (DESIGN.md section 6) as pure functions. No browser APIs here.
// The voice controller keeps one `fb` object and replaces it with the result of each call.

// Recognition language is never rotated automatically (it trapped English speakers in hi-IN/kn-IN). Default en-IN; change it in Settings.
export const LANGS = Object.freeze(['en-IN', 'hi-IN', 'kn-IN']);
export const DEFAULT_LANGUAGE = 'en-IN';
export const MAX_AUTO_RESTARTS = 3;

export const BANNERS = Object.freeze({
  denied: 'Allow the microphone',
  unsupported: 'Use Chrome on Android or desktop',
  offline: 'Voice needs internet in Chrome',
  noMic: 'No microphone found',
  language: 'This language is not supported. Pick another in Settings',
});

export const initialFallback = () => ({ failCount: 0, buttonsOnly: false });

// Which recognition language to use: the one chosen in Settings, otherwise en-IN ("auto" from older settings means en-IN).
export const languageFor = (fb, setting) => (LANGS.includes(setting) ? setting : DEFAULT_LANGUAGE);

// failure: { type: 'no-speech' | 'low-confidence', heard? }
// Returns { fb, line, buttons }: what to say and whether to show the button pad.
export function recordFailure(fb, failure) {
  const failCount = fb.failCount + 1;
  const buttons = failCount >= 2;
  let line;
  if (buttons) line = 'Please tap.';
  else if (failure.type === 'low-confidence' && failure.heard) line = `I heard, ${failure.heard}. Say again.`;
  else line = 'Sorry, say again.';
  return { fb: { failCount, buttonsOnly: buttons }, line, buttons };
}

// A successful command, a button tap or a mic tap turns voice back on.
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
    case 'language-not-supported': return { banner: BANNERS.language, buttonsOnly: false, tone: 'notUnderstood' };
    default: return { ignore: true };
  }
}

export const shouldRestart = (restarts) => restarts < MAX_AUTO_RESTARTS;
