// Shown only while a confirmation is pending. Giant YES and NO side by side.
export default function ConfirmBar({ onYes, onNo }) {
  return (
    <div className="confirm-bar" role="group" aria-label="Confirm">
      <button type="button" className="btn-yes" onClick={onYes}>YES</button>
      <button type="button" className="btn-no" onClick={onNo}>NO</button>
    </div>
  );
}
