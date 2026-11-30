// Persistent red Hang up: shown on Home whenever any call is ringing, connected, held or merged. Sticks to the top while scrolling.
export default function HangUpButton({ onPress }) {
  return (
    <div className="hangup-sticky">
      <button type="button" className="hangup-btn" onClick={onPress}>Hang up</button>
    </div>
  );
}
