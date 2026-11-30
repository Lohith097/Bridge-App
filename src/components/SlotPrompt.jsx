const title = (s) => s.replace(/^(operator|lineman)(\d)$/, (m, r, n) => `${r[0].toUpperCase()}${r.slice(1)} ${n}`);
const ALL_SLOTS = ['operator1', 'operator2', 'operator3', 'operator4', 'lineman1', 'lineman2', 'lineman3', 'lineman4'];

// Shown while Bridge is asking "Which operator? Say 1 to 4." Large tap buttons as an instant fallback to voice.
//   role known, number missing -> 1 2 3 4
//   number known, role missing -> Operator / Lineman
//   neither known              -> all eight slots
export default function SlotPrompt({ prompt, onPick, onCancel }) {
  if (!prompt) return null;
  const { role, number, question } = prompt;
  return (
    <div className="slot-prompt" role="group" aria-label="Pick a number">
      <p className="slot-question">{question || `Which ${role || 'person'}? Say 1 to 4.`}</p>

      {role && !number && (
        <div className="num-grid">
          {[1, 2, 3, 4].map((n) => (
            <button key={n} type="button" className="num-btn" onClick={() => onPick(`${role}${n}`)} aria-label={`${title(`${role}${n}`)}`}>
              {n}
            </button>
          ))}
        </div>
      )}

      {!role && number && (
        <div className="pad pad-2">
          {['operator', 'lineman'].map((r) => (
            <button key={r} type="button" onClick={() => onPick(`${r}${number}`)}>{title(`${r}${number}`)}</button>
          ))}
        </div>
      )}

      {!role && !number && (
        <div className="pad pad-2">
          {ALL_SLOTS.map((s) => <button key={s} type="button" onClick={() => onPick(s)}>{title(s)}</button>)}
        </div>
      )}

      <button type="button" className="slot-cancel" onClick={onCancel}>Cancel</button>
    </div>
  );
}
