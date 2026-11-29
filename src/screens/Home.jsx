import { useEffect, useSyncExternalStore } from 'react';
import { orchestrator, voice, contacts, engineMode } from '../runtime.js';
import { EVENTS as E, STATES as S } from '../core/states.js';
import StatusBar from '../components/StatusBar.jsx';
import MicButton from '../components/MicButton.jsx';
import CallList from '../components/CallList.jsx';
import ConfirmBar from '../components/ConfirmBar.jsx';
import ButtonPad from '../components/ButtonPad.jsx';

const dotFor = (c) => (c >= 0.8 ? 'dot-green' : c >= 0.6 ? 'dot-amber' : 'dot-red');
const ACTIVE = new Set([S.RINGING, S.CONNECTED, S.ON_HOLD, S.MERGED]);

// Keep the screen awake while a call is active (where the browser supports it).
function useWakeLock(active) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return undefined;
    let lock = null;
    let cancelled = false;
    navigator.wakeLock.request('screen').then((l) => { if (cancelled) l.release(); else lock = l; }).catch(() => {});
    return () => { cancelled = true; if (lock) lock.release().catch(() => {}); };
  }, [active]);
}

export default function Home() {
  const snap = useSyncExternalStore(orchestrator.subscribe, orchestrator.getSnapshot);
  const v = useSyncExternalStore(voice.subscribe, voice.getSnapshot);
  const { state, ctx } = snap;
  useWakeLock(ACTIVE.has(state));

  const confirming = state === S.CONFIRMING || (state === S.LOGGING && ctx.logDraft.step === 'confirm');
  const showPad = state === S.ERROR || (!confirming && (v.buttonsOnly || v.banner));
  const padMode = state === S.ERROR ? 'error' : state === S.LOGGING ? 'log' : 'call';

  return (
    <section className="screen home">
      <StatusBar status={snap.status} mode={engineMode} />

      {v.banner && <div className="banner" role="alert">{v.banner}. Use the buttons below.</div>}

      <div className="heard" aria-live="polite">
        {v.heard ? (
          <>
            <span className={`dot ${dotFor(v.heard.confidence)}`} aria-hidden="true" />
            <span>Heard: “{v.heard.text}”</span>
          </>
        ) : <span className="heard-empty">Heard words appear here</span>}
      </div>

      <CallList calls={snap.calls} contacts={contacts.toContext()} />

      <MicButton mic={v.mic} onTap={voice.tapMic} />

      {confirming && (
        <ConfirmBar
          onYes={() => voice.press({ type: E.YES })}
          onNo={() => voice.press({ type: E.NO })}
        />
      )}

      {showPad && <ButtonPad mode={padMode} logStep={ctx.logDraft.step} onPress={voice.press} />}
    </section>
  );
}
