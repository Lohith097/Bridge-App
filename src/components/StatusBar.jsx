// One line of state text (24 px bold, announced politely) plus the mode badge.
export default function StatusBar({ status, mode }) {
  return (
    <header className="status-bar">
      <p className="status-text" aria-live="polite">{status}</p>
      <span className={`mode-badge mode-${mode}`}>{mode === 'live' ? 'LIVE' : 'SIMULATION'}</span>
    </header>
  );
}
