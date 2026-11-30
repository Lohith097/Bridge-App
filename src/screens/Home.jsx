import { useEffect, useSyncExternalStore } from 'react';
import { orchestrator, voice, contacts, settings, engineMode } from '../runtime.js';
import { EVENTS as E, STATES as S } from '../core/states.js';
import StatusBar from '../components/StatusBar.jsx';
import MicButton from '../components/MicButton.jsx';
import CallList from '../components/CallList.jsx';
import ConfirmBar from '../components/ConfirmBar.jsx';
import ButtonPad from '../components/ButtonPad.jsx';
import HangUpButton from '../components/HangUpButton.jsx';
import SlotPrompt from '../components/SlotPrompt.jsx';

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
  const s = useSyncExternalStore(settings.subscribe, settings.get);
  const { state, ctx } = snap;
  useWakeLock(ACTIVE.has(state));

  const hasCall = snap.calls.length > 0 || state === S.RINGING;
  const logging = state === S.LOGGING;
  const confirming = state === S.CONFIRMING || (logging && ctx.logDraft.step === 'confirm');
  const showPad = state === S.ERROR || logging || (!confirming && (v.buttonsOnly || v.banner));
  const padMode = state === S.ERROR ? 'error' : logging ? 'log' : 'call';

  return (
    <section className="screen home">
      <StatusBar status={snap.status} mode={engineMode} />

      {hasCall && <HangUpButton onPress={() => voice.press({ type: E.HANGUP })} />}

      {v.banner && <div className="banner" role="alert">{v.banner}. Use the buttons below.</div>}

      <div className="heard" aria-live="polite">
        {v.heard ? (
          <>
            <span className={`dot ${v.heard.interim ? 'dot-grey' : dotFor(v.heard.confidence)}`} aria-hidden="true" />
            <span>{v.heard.interim ? 'Hearing' : 'Heard'}: “{v.heard.text}”</span>
          </>
        ) : <span className="heard-empty">Heard words appear here</span>}
      </div>
      {v.heard && v.heard.alternatives && v.heard.alternatives.length > 1 && (
        <p className="heard-alts">All heard: {v.heard.alternatives.map((a) => `“${a}”`).join('  ')}</p>
      )}

      <SlotPrompt
        prompt={v.slotPrompt}
        onPick={(slot) => voice.press({ type: E.VOICE_COMMAND, intent: v.slotPrompt.intent, slot })}
        onCancel={() => voice.press({ type: E.CANCEL })}
      />

      <CallList calls={snap.calls} contacts={contacts.toContext()} />

      <label className="toggle">
        <input type="checkbox" role="switch" checked={s.handsFree} onChange={(e) => settings.set({ handsFree: e.target.checked })} />
        <span>Hands-free (Always listening)</span>
      </label>

      <MicButton mic={v.mic} onTap={voice.tapMic} handsFree={s.handsFree} compact={logging || hasCall} />

      {confirming && (
        <ConfirmBar
          onYes={() => voice.press({ type: E.YES })}
          onNo={() => voice.press({ type: E.NO })}
        />
      )}

      {showPad && <ButtonPad mode={padMode} draft={ctx.logDraft} onPress={voice.press} />}
    </section>
  );
}
