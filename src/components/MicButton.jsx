// Big round mic. idle = yellow, listening = pulsing red ring, speaking = blue, disabled = grey.
// Tapping ALWAYS starts listening right away (it also resets any "Please tap" mode).
const LABEL = {
  idle: 'Tap to speak',
  listening: 'Listening…',
  speaking: 'Bridge is speaking',
  disabled: 'Voice not available',
};

export default function MicButton({ mic, onTap, handsFree = false, compact = false }) {
  const label = handsFree && mic === 'listening' ? 'Always listening…' : handsFree && mic === 'idle' ? 'Tap once to start hands-free' : LABEL[mic];
  return (
    <div className="mic-wrap">
      <button
        type="button"
        className={`mic mic-${mic} ${compact ? 'mic-compact' : ''}`}
        onClick={onTap}
        disabled={mic === 'disabled'}
        aria-label={`Microphone. ${label}`}
      >
        <svg viewBox="0 0 24 24" width="38%" height="38%" aria-hidden="true" fill="currentColor">
          <path d="M12 15a4 4 0 0 0 4-4V6a4 4 0 0 0-8 0v5a4 4 0 0 0 4 4Zm6-4a1 1 0 1 0-2 0 4 4 0 0 1-8 0 1 1 0 1 0-2 0 6 6 0 0 0 5 5.91V19H9a1 1 0 1 0 0 2h6a1 1 0 1 0 0-2h-2v-2.09A6 6 0 0 0 18 11Z" />
        </svg>
      </button>
      <p className="mic-label">{label}</p>
    </div>
  );
}
